import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

import { Compute } from './constructs/compute';
import { Database } from './constructs/database';
import { Observability } from './constructs/observability';
import { Storage } from './constructs/storage';

export interface KhatavaniStackProps extends cdk.StackProps {
  /**
   * Deployment stage: "dev" or "prod".
   * Controls resource names, removal policies, and deletion protection.
   * Sourced from CDK context key `stageName`.
   */
  readonly stageName: string;
  /** Optional CIDR allowed to use SSH; SSM Session Manager is the default. */
  readonly sshCidr?: string;
}

/**
 * Root CDK stack for Khatavani infrastructure.
 *
 * Composes four constructs:
 *   - Storage      : DynamoDB ledger table + S3 assets bucket
 *   - Observability: CloudWatch log groups + SNS topic + CPU alarms
 *   - Database     : RDS PostgreSQL 16 (db.t3.micro, 20 GB gp2, single-AZ)
 *   - Compute      : EC2 t2.micro (Amazon Linux 2023) + IAM instance profile
 *
 * Construction order:
 *   1. VPC lookup (default VPC — no NAT Gateway cost)
 *   2. Storage — ARNs needed by Compute IAM policies
 *   3. Standalone API log group — ARN needed by Compute IAM policy
 *   4. Database — needs VPC and the EC2 SG (created inside Compute, so we
 *      create the SG here and pass it to both Database and Compute)
 *   5. Compute — reuses the pre-created SG, receives log group + storage ARNs
 *   6. Observability — wires alarms to EC2 + RDS instances; owns additional
 *      log groups (Keycloak, PowerSync) alongside the shared API log group
 *
 * Design decisions:
 *   - Default VPC avoids NAT Gateway charges (~$32/month each)
 *   - Secrets are stored in SSM Parameter Store SecureString
 *   - No secrets or account IDs are hardcoded anywhere in this stack
 */
export class KhatavaniStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: KhatavaniStackProps) {
    super(scope, id, props);

    const { stageName } = props;
    if (stageName === 'sandbox' && props.env?.region !== 'us-east-2') {
      throw new Error('Sandbox resources are restricted to us-east-2.');
    }

    // ── 1. VPC ────────────────────────────────────────────────────────────────
    const vpc = ec2.Vpc.fromLookup(this, 'DefaultVpc', { isDefault: true });

    // ── 2. Storage ────────────────────────────────────────────────────────────
    const storage = new Storage(this, 'Storage', {
      stageName,
      account: this.account,
    });

    // ── 3. API Log Group ──────────────────────────────────────────────────────
    // Created here (outside Observability) so its ARN is available for the
    // Compute IAM policy before the Observability construct is built.
    const apiLogGroup = new logs.LogGroup(this, 'ApiLogGroup', {
      logGroupName: `/khatavani/${stageName}/api`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ── 4. EC2 Security Group (shared between Database and Compute) ───────────
    // Created here so Database can reference it in its ingress rule before
    // the full Compute construct is instantiated.
    const ec2Sg = new ec2.SecurityGroup(this, 'Ec2Sg', {
      vpc,
      securityGroupName: `khatavani-ec2-sg-${stageName}`,
      description: 'EC2 security group for Khatavani app server',
      allowAllOutbound: true,
    });
    if (props.sshCidr) {
      ec2Sg.addIngressRule(
        ec2.Peer.ipv4(props.sshCidr),
        ec2.Port.tcp(22),
        'SSH from configured CIDR',
      );
    }
    ec2Sg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'HTTP');
    ec2Sg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS');

    // ── 5. Database ───────────────────────────────────────────────────────────
    const database = new Database(this, 'Database', {
      stageName,
      vpc,
      ec2SecurityGroup: ec2Sg,
    });

    // ── 6. Compute ────────────────────────────────────────────────────────────
    const compute = new Compute(this, 'Compute', {
      stageName,
      vpc,
      existingSecurityGroup: ec2Sg,
      assetsBucketArn: storage.assetsBucket.bucketArn,
      ledgerTableArn: storage.ledgerTable.tableArn,
      apiLogGroup,
    });

    // ── 7. Observability ──────────────────────────────────────────────────────
    new Observability(this, 'Observability', {
      stageName,
      ec2Instance: compute.instance,
      rdsInstance: database.instance,
      apiLogGroup,
    });

    if (stageName === 'sandbox') {
      const repository = new ecr.Repository(this, 'SandboxImages', {
        repositoryName: 'khatavani-api-sandbox',
        removalPolicy: cdk.RemovalPolicy.DESTROY,
        emptyOnDelete: true,
        imageScanOnPush: false,
      });
      new cdk.CfnOutput(this, 'EcrRepositoryUri', {
        value: repository.repositoryUri,
      });
    }

    // ── Stack-level Outputs ───────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'StackName', {
      value: this.stackName,
      description: 'CloudFormation stack name',
    });

    new cdk.CfnOutput(this, 'Region', {
      value: this.region,
      description: 'Deployment region',
    });

    new cdk.CfnOutput(this, 'StageName', {
      value: stageName,
      description: 'Deployment stage',
    });
  }
}
