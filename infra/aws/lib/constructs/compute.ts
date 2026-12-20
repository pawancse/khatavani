import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ComputeProps {
  /** Stage name: "dev" or "prod" */
  readonly stageName: string;
  /** VPC to deploy into */
  readonly vpc: ec2.IVpc;
  /**
   * Pre-created EC2 security group to attach to the instance.
   * Created in the parent stack so Database can reference its ID before
   * this construct is instantiated.
   */
  readonly existingSecurityGroup: ec2.SecurityGroup;
  /** S3 bucket ARN this instance is allowed to read/write */
  readonly assetsBucketArn: string;
  /** DynamoDB table ARN this instance is allowed to read/write */
  readonly ledgerTableArn: string;
  /** CloudWatch log group this instance writes to */
  readonly apiLogGroup: logs.LogGroup;
}

/**
 * Provisions:
 *  - IAM instance profile with least-privilege permissions
 *  - EC2 t2.micro (Amazon Linux 2023) with Docker + Docker Compose v2 UserData
 *
 * The security group is created in the parent stack (KhatavaniStack) and
 * passed in via `existingSecurityGroup` so that Database can reference its ID
 * in an ingress rule without a circular dependency.
 */
export class Compute extends Construct {
  /** The EC2 instance */
  public readonly instance: ec2.Instance;
  /** IAM role attached to the EC2 instance profile */
  public readonly instanceRole: iam.Role;

  constructor(scope: Construct, id: string, props: ComputeProps) {
    super(scope, id);

    // ── IAM Role ──────────────────────────────────────────────────────────────
    this.instanceRole = new iam.Role(this, 'InstanceRole', {
      roleName: `khatavani-ec2-role-${props.stageName}`,
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      description: 'EC2 instance role for Khatavani app server',
    });

    // SSM Session Manager — remote shell without permanently open port 22
    this.instanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName(
        'AmazonSSMManagedInstanceCore',
      ),
    );

    // ECR — pull Docker images
    this.instanceRole.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName(
        'AmazonEC2ContainerRegistryReadOnly',
      ),
    );

    // CloudWatch Logs — write structured API logs to the specific log group only
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'CloudWatchLogs',
        effect: iam.Effect.ALLOW,
        actions: [
          'logs:CreateLogStream',
          'logs:PutLogEvents',
          'logs:DescribeLogStreams',
        ],
        resources: [
          props.apiLogGroup.logGroupArn,
          `${props.apiLogGroup.logGroupArn}:*`,
          // Keycloak and PowerSync log groups share the same prefix
          `arn:aws:logs:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:log-group:/khatavani/${props.stageName}/*`,
        ],
      }),
    );

    // CloudWatch Metrics — push custom metrics under the Khatavani namespace
    // PutMetricData does not support resource-level restrictions; namespace
    // condition limits blast radius.
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'CloudWatchMetrics',
        effect: iam.Effect.ALLOW,
        actions: ['cloudwatch:PutMetricData'],
        resources: ['*'],
        conditions: {
          StringEquals: { 'cloudwatch:namespace': 'Khatavani' },
        },
      }),
    );

    // S3 — read/write to the assets bucket only
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'S3AssetsList',
        effect: iam.Effect.ALLOW,
        actions: ['s3:ListBucket'],
        resources: [props.assetsBucketArn],
      }),
    );
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'S3AssetsObjects',
        effect: iam.Effect.ALLOW,
        actions: [
          's3:GetObject',
          's3:PutObject',
          's3:DeleteObject',
        ],
        resources: [`${props.assetsBucketArn}/*`],
      }),
    );

    // DynamoDB — read/write to the ledger table only
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'DynamoDbLedger',
        effect: iam.Effect.ALLOW,
        actions: [
          'dynamodb:PutItem',
          'dynamodb:GetItem',
          'dynamodb:Query',
          'dynamodb:DescribeTable',
        ],
        resources: [
          props.ledgerTableArn,
          `${props.ledgerTableArn}/index/*`,
        ],
      }),
    );

    // SES — send transactional email
    // SES SendEmail does not support per-identity ARN restrictions cross-region
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'SesSend',
        effect: iam.Effect.ALLOW,
        actions: ['ses:SendEmail', 'ses:SendRawEmail'],
        resources: ['*'],
      }),
    );

    // SSM Parameter Store — read runtime config and secrets under the stage path
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'SsmParameters',
        effect: iam.Effect.ALLOW,
        actions: [
          'ssm:GetParameter',
          'ssm:GetParameters',
          'ssm:GetParametersByPath',
        ],
        resources: [
          `arn:aws:ssm:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:parameter/khatavani/${props.stageName}/*`,
        ],
      }),
    );
    this.instanceRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'SsmInitStatus',
        effect: iam.Effect.ALLOW,
        actions: ['ssm:PutParameter'],
        resources: [
          `arn:aws:ssm:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:parameter/khatavani/${props.stageName}/ec2/init-complete`,
        ],
      }),
    );

    // ── UserData ──────────────────────────────────────────────────────────────
    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      'set -euxo pipefail',
      '',
      '# ── System update ────────────────────────────────────────────────────',
      'dnf update -y',
      '',
      '# ── Docker (Amazon Linux 2023 ships docker via dnf) ──────────────────',
      'dnf install -y docker',
      'systemctl enable docker',
      'systemctl start docker',
      'usermod -aG docker ec2-user',
      '',
      '# ── Docker Compose v2 plugin ─────────────────────────────────────────',
      'mkdir -p /usr/local/lib/docker/cli-plugins',
      'curl -SL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64" \\',
      '  -o /usr/local/lib/docker/cli-plugins/docker-compose',
      'chmod +x /usr/local/lib/docker/cli-plugins/docker-compose',
      '',
      '# ── AWS CLI v2 ───────────────────────────────────────────────────────',
      'dnf install -y unzip',
      'curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip',
      'unzip -q /tmp/awscliv2.zip -d /tmp',
      '/tmp/aws/install',
      'rm -rf /tmp/awscliv2.zip /tmp/aws',
      '',
      '# ── CloudWatch agent ─────────────────────────────────────────────────',
      'dnf install -y amazon-cloudwatch-agent',
      'systemctl enable amazon-cloudwatch-agent',
      '',
      '# ── App directory ────────────────────────────────────────────────────',
      'mkdir -p /opt/khatavani',
      'chown ec2-user:ec2-user /opt/khatavani',
      '',
      '# ── Write init-complete marker to SSM ────────────────────────────────',
      `aws ssm put-parameter \\`,
      `  --name "/khatavani/${props.stageName}/ec2/init-complete" \\`,
      `  --value "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \\`,
      `  --type String --overwrite \\`,
      `  --region ${cdk.Stack.of(this).region}`,
    );

    // ── EC2 Instance ──────────────────────────────────────────────────────────
    this.instance = new ec2.Instance(this, 'Instance', {
      instanceName: `khatavani-app-${props.stageName}`,
      vpc: props.vpc,
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T2,
        ec2.InstanceSize.MICRO,
      ),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      securityGroup: props.existingSecurityGroup,
      role: this.instanceRole,
      userData,
      blockDevices: [
        {
          deviceName: '/dev/xvda',
          volume: ec2.BlockDeviceVolume.ebs(8, {
            volumeType: ec2.EbsDeviceVolumeType.GP3,
            encrypted: true,
            deleteOnTermination: true,
          }),
        },
      ],
      // Enforce IMDSv2 to prevent SSRF-based credential theft
      requireImdsv2: true,
    });

    // ── Outputs ───────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'InstancePublicIp', {
      exportName: `KhatavaniEc2PublicIp-${props.stageName}`,
      value: this.instance.instancePublicIp,
      description: 'EC2 public IP — point your DNS A record here',
    });

    new cdk.CfnOutput(this, 'InstanceId', {
      exportName: `KhatavaniEc2InstanceId-${props.stageName}`,
      value: this.instance.instanceId,
      description: 'EC2 instance ID',
    });
  }
}
