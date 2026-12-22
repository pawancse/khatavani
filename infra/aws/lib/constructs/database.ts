import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface DatabaseProps {
  /** Stage name: "dev" or "prod" */
  readonly stageName: string;
  /** VPC to deploy into */
  readonly vpc: ec2.IVpc;
  /** Security group of the EC2 instance — only this SG can reach port 5432 */
  readonly ec2SecurityGroup: ec2.ISecurityGroup;
}

/**
 * Provisions:
 *  - Security group for RDS (port 5432 from EC2 SG only)
 *  - RDS PostgreSQL 16, db.t3.micro, 20 GB gp2, single-AZ
 *  - Credentials read from a pre-created SSM Parameter Store SecureString
 *  - Removal policy: DESTROY for dev (safe to recreate), RETAIN for prod
 */
export class Database extends Construct {
  /** The RDS instance */
  public readonly instance: rds.DatabaseInstance;
  /** Security group attached to RDS */
  public readonly securityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: DatabaseProps) {
    super(scope, id);

    const isProduction = props.stageName === 'prod';
    const isSandbox = props.stageName === 'sandbox';

    // ── Security Group ────────────────────────────────────────────────────────
    this.securityGroup = new ec2.SecurityGroup(this, 'Sg', {
      vpc: props.vpc,
      securityGroupName: `khatavani-rds-sg-${props.stageName}`,
      description: 'RDS security group - allows PostgreSQL from EC2 SG only',
      allowAllOutbound: false,
    });

    // Allow inbound PostgreSQL only from the EC2 instance security group
    this.securityGroup.addIngressRule(
      ec2.Peer.securityGroupId(props.ec2SecurityGroup.securityGroupId),
      ec2.Port.tcp(5432),
      'PostgreSQL from EC2 app server',
    );

    // ── RDS Instance ──────────────────────────────────────────────────────────
    this.instance = new rds.DatabaseInstance(this, 'Instance', {
      instanceIdentifier: `khatavani-postgres-${props.stageName}`,
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16,
      }),
      // db.t3.micro stays within AWS free tier (750 hrs/month)
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),
      vpc: props.vpc,
      vpcSubnets: {
        // Use public subnets to avoid NAT Gateway costs in dev.
        // The RDS SG restricts access to the EC2 SG, so it is not publicly reachable.
        subnetType: ec2.SubnetType.PUBLIC,
      },
      securityGroups: [this.securityGroup],

      // The standard-tier SecureString must exist before deployment.
      // SSM dynamic references keep the value out of the synthesized template.
      // The EC2 instance reads it via: ssm:GetParameter with decryption.
      // Parameter path: /khatavani/{stageName}/rds/password
      credentials: rds.Credentials.fromPassword(
        'khatavani',
        cdk.SecretValue.ssmSecure(
          `/khatavani/${props.stageName}/rds/password`,
        ),
      ),

      databaseName: 'khatavani',
      allocatedStorage: 20, // 20 GB — AWS free tier limit
      storageType: rds.StorageType.GP2,
      storageEncrypted: true,

      // Single-AZ: free tier does not cover Multi-AZ
      multiAz: false,

      // Automated backups: 7-day window (free for single-AZ within 20 GB)
      backupRetention: cdk.Duration.days(isProduction ? 14 : 7),
      ...(isSandbox ? { deleteAutomatedBackups: true } : {}),
      preferredBackupWindow: '02:00-03:00', // UTC — 07:30–08:30 IST
      preferredMaintenanceWindow: 'sun:03:00-sun:04:00',

      // Disable public access — only reachable from within the VPC via the SG
      publiclyAccessible: false,

      // Auto-upgrade minor versions (security patches)
      autoMinorVersionUpgrade: true,

      deletionProtection: isProduction,
      removalPolicy: isProduction
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,

      // Emit enhanced monitoring metrics to CloudWatch
      enablePerformanceInsights: false, // Requires t3.medium or larger for free tier
      cloudwatchLogsExports: ['postgresql', 'upgrade'],
      ...(isSandbox ? {} : { cloudwatchLogsRetention: 30 }),
    });

    if (isSandbox) {
      for (const stream of ['postgresql', 'upgrade']) {
        const group = new logs.LogGroup(this, `${stream}Logs`, {
          logGroupName: `/aws/rds/instance/khatavani-postgres-sandbox/${stream}`,
          retention: logs.RetentionDays.ONE_MONTH,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        });
        this.instance.node.addDependency(group);
      }
    }

    // ── Outputs ───────────────────────────────────────────────────────────────

    // Create this standard-tier SecureString before the first deployment.
    new cdk.CfnOutput(this, 'RdsPasswordSsmPath', {
      exportName: `KhatavaniRdsPasswordSsmPath-${props.stageName}`,
      value: `/khatavani/${props.stageName}/rds/password`,
      description:
        'SSM SecureString path holding the RDS password (free - no Secrets Manager cost)',
    });

    new cdk.CfnOutput(this, 'RdsEndpoint', {
      exportName: `KhatavaniRdsEndpoint-${props.stageName}`,
      value: this.instance.instanceEndpoint.hostname,
      description: 'RDS PostgreSQL endpoint hostname',
    });

    new cdk.CfnOutput(this, 'RdsPort', {
      exportName: `KhatavaniRdsPort-${props.stageName}`,
      value: this.instance.instanceEndpoint.port.toString(),
      description: 'RDS PostgreSQL port',
    });
  }
}
