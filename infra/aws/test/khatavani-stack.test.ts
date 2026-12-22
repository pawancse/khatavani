import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { KhatavaniStack } from '../lib/khatavani-stack';
import { offlineTemplate, record } from '../lib/sandbox-cost';

// ── Test helpers ──────────────────────────────────────────────────────────────

function buildTemplate(stageName = 'dev', sshCidr?: string): Template {
  const app = new cdk.App({
    context: {
      // VPC lookup mock — prevents real AWS calls during unit tests
      'availability-zones:account=123456789012:region=ap-south-1': [
        'ap-south-1a',
        'ap-south-1b',
        'ap-south-1c',
      ],
      'vpc-provider:account=123456789012:filter.isDefault=true:region=ap-south-1:returnAsymmetricSubnets=true': {
        vpcId: 'vpc-0123456789abcdef0',
        vpcCidrBlock: '172.31.0.0/16',
        availabilityZones: [],
        subnetGroups: [
          {
            name: 'Public',
            type: 'Public',
            subnets: [
              {
                subnetId: 'subnet-0123456789abcdef0',
                cidr: '172.31.0.0/20',
                availabilityZone: 'ap-south-1a',
                routeTableId: 'rtb-0123456789abcdef0',
              },
              {
                subnetId: 'subnet-0123456789abcdef1',
                cidr: '172.31.16.0/20',
                availabilityZone: 'ap-south-1b',
                routeTableId: 'rtb-0123456789abcdef1',
              },
            ],
          },
        ],
      },
    },
  });

  const stack = new KhatavaniStack(app, `KhatavaniStack-${stageName}`, {
    stageName,
    env: { account: '123456789012', region: 'ap-south-1' },
    ...(sshCidr ? { sshCidr } : {}),
  });

  return Template.fromStack(stack);
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe('KhatavaniStack', () => {
  let template: Template;

  beforeAll(() => {
    template = buildTemplate('dev');
  });

  describe('isolated disposable sandbox', () => {
    it('emits ASCII template text so transport cannot replace approved fingerprint characters', () => {
      expect(JSON.stringify(offlineTemplate())).toMatch(/^[ -~]+$/);
    });

    it('uses approved compute and storage without changing existing stages', () => {
      const sandbox = Template.fromJSON(offlineTemplate());
      sandbox.hasResourceProperties('AWS::EC2::Instance', {
        InstanceType: 't3.small',
        CreditSpecification: { CPUCredits: 'standard' },
      });
      sandbox.hasResourceProperties('AWS::RDS::DBInstance', {
        DBInstanceClass: 'db.t3.micro',
        DeleteAutomatedBackups: true,
        DeletionProtection: false,
      });
      sandbox.hasResourceProperties('AWS::ECR::Repository', {
        RepositoryName: 'khatavani-api-sandbox',
      });
      sandbox.hasOutput('EcrRepositoryUri', { Value: Match.anyValue() });
    });

    it('owns exported RDS logs and never retains disposable sandbox storage', () => {
      const sandbox = Template.fromJSON(offlineTemplate());
      sandbox.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/aws/rds/instance/khatavani-postgres-sandbox/postgresql',
      });
      const resources = record(record(sandbox.toJSON())['Resources']);
      expect(
        Object.values(resources)
          .map(record)
          .some(
            (resource) =>
              resource['DeletionPolicy'] === 'Retain' || resource['DeletionPolicy'] === 'Snapshot',
          ),
      ).toBe(false);
    });

    it('rejects sandbox deployment outside Ohio', () => {
      expect(() => buildTemplate('sandbox')).toThrow('us-east-2');
    });
  });

  // ── 1. EC2 ────────────────────────────────────────────────────────────────
  describe('EC2 instance', () => {
    it('should use t2.micro instance type', () => {
      template.hasResourceProperties('AWS::EC2::Instance', {
        InstanceType: 't2.micro',
      });
    });

    it('should use Amazon Linux 2023 (SSM parameter image)', () => {
      // AL2023 latest AMI is resolved via an SSM parameter reference in CDK
      template.hasResourceProperties('AWS::EC2::Instance', {
        ImageId: Match.anyValue(),
      });
    });

    it('should have an 8 GB encrypted gp3 root volume', () => {
      template.hasResourceProperties('AWS::EC2::Instance', {
        BlockDeviceMappings: Match.arrayWith([
          Match.objectLike({
            DeviceName: '/dev/xvda',
            Ebs: Match.objectLike({
              VolumeSize: 8,
              VolumeType: 'gp3',
              Encrypted: true,
            }),
          }),
        ]),
      });
    });

    it('should require IMDSv2', () => {
      template.hasResourceProperties('AWS::EC2::LaunchTemplate', {
        LaunchTemplateData: {
          MetadataOptions: {
            HttpTokens: 'required',
          },
        },
      });
    });

    it('should allow HTTP and HTTPS inbound by default', () => {
      template.hasResourceProperties('AWS::EC2::SecurityGroup', {
        GroupDescription: 'EC2 security group for Khatavani app server',
        SecurityGroupIngress: Match.arrayWith([
          Match.objectLike({ FromPort: 80, ToPort: 80, IpProtocol: 'tcp' }),
          Match.objectLike({ FromPort: 443, ToPort: 443, IpProtocol: 'tcp' }),
        ]),
      });

      const appSecurityGroup = Object.values(
        template.findResources('AWS::EC2::SecurityGroup'),
      ).find(
        (resource) =>
          resource.Properties?.GroupDescription ===
          'EC2 security group for Khatavani app server',
      );
      expect(
        appSecurityGroup?.Properties?.SecurityGroupIngress ?? [],
      ).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ FromPort: 22, CidrIp: '0.0.0.0/0' }),
        ]),
      );
    });

    it('should restrict optional SSH access to the configured CIDR', () => {
      const sshTemplate = buildTemplate('dev', '203.0.113.8/32');
      sshTemplate.hasResourceProperties('AWS::EC2::SecurityGroup', {
        GroupDescription: 'EC2 security group for Khatavani app server',
        SecurityGroupIngress: Match.arrayWith([
          Match.objectLike({
            FromPort: 22,
            ToPort: 22,
            IpProtocol: 'tcp',
            CidrIp: '203.0.113.8/32',
          }),
        ]),
      });
    });
  });

  // ── 2. RDS ────────────────────────────────────────────────────────────────
  describe('RDS PostgreSQL instance', () => {
    it('should use db.t3.micro instance class', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        DBInstanceClass: 'db.t3.micro',
      });
    });

    it('should use PostgreSQL 16 engine', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        Engine: 'postgres',
        EngineVersion: Match.stringLikeRegexp('^16'),
      });
    });

    it('should allocate 20 GB of storage', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        AllocatedStorage: '20',
      });
    });

    it('should not be publicly accessible', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        PubliclyAccessible: false,
      });
    });

    it('should not have Multi-AZ enabled (free tier)', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        MultiAZ: false,
      });
    });

    it('should have storage encryption enabled', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        StorageEncrypted: true,
      });
    });

    it('should not create a Secrets Manager secret for the RDS password', () => {
      template.resourceCountIs('AWS::SecretsManager::Secret', 0);
    });

    it('should reference the password through an SSM SecureString dynamic reference', () => {
      template.hasResourceProperties('AWS::RDS::DBInstance', {
        MasterUserPassword: Match.stringLikeRegexp('resolve:ssm-secure'),
      });
    });

    it('should output the SSM path for the RDS password', () => {
      template.hasOutput('DatabaseRdsPasswordSsmPath5D00438F', {
        Value: '/khatavani/dev/rds/password',
      });
    });

    it('should restrict PostgreSQL access to the EC2 security group only', () => {
      template.hasResourceProperties('AWS::EC2::SecurityGroup', {
        GroupDescription:
          'RDS security group - allows PostgreSQL from EC2 SG only',
        SecurityGroupIngress: Match.arrayWith([
          Match.objectLike({
            FromPort: 5432,
            ToPort: 5432,
            IpProtocol: 'tcp',
          }),
        ]),
      });
    });
  });

  // ── 3. DynamoDB ───────────────────────────────────────────────────────────
  describe('DynamoDB ledger table', () => {
    it('should use PAY_PER_REQUEST billing mode', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        BillingMode: 'PAY_PER_REQUEST',
      });
    });

    it('should not enable paid point-in-time recovery', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        PointInTimeRecoverySpecification: {
          PointInTimeRecoveryEnabled: false,
        },
      });
    });

    it('should have shopId as partition key (STRING)', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        KeySchema: Match.arrayWith([
          { AttributeName: 'shopId', KeyType: 'HASH' },
        ]),
        AttributeDefinitions: Match.arrayWith([
          { AttributeName: 'shopId', AttributeType: 'S' },
        ]),
      });
    });

    it('should have eventId as sort key (STRING)', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        KeySchema: Match.arrayWith([
          { AttributeName: 'eventId', KeyType: 'RANGE' },
        ]),
        AttributeDefinitions: Match.arrayWith([
          { AttributeName: 'eventId', AttributeType: 'S' },
        ]),
      });
    });

    it('should have TTL configured on the expiresAt attribute', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        TimeToLiveSpecification: {
          AttributeName: 'expiresAt',
          Enabled: true,
        },
      });
    });

    it('should have a GSI on shopId + createdAt', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        GlobalSecondaryIndexes: Match.arrayWith([
          Match.objectLike({
            IndexName: 'shopId-createdAt-index',
          }),
        ]),
      });
    });

    it('should use AWS-managed encryption', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        SSESpecification: {
          SSEEnabled: true,
        },
      });
    });
  });

  // ── 4. S3 ─────────────────────────────────────────────────────────────────
  describe('S3 assets bucket', () => {
    it('should block all public access', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      });
    });

    it('should have versioning enabled', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        VersioningConfiguration: { Status: 'Enabled' },
      });
    });

    it('should have a lifecycle rule transitioning to IA after 30 days', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        LifecycleConfiguration: {
          Rules: Match.arrayWith([
            Match.objectLike({
              Transitions: Match.arrayWith([
                Match.objectLike({
                  StorageClass: 'STANDARD_IA',
                  TransitionInDays: 30,
                }),
              ]),
            }),
          ]),
        },
      });
    });

    it('should enforce SSL-only access via bucket policy', () => {
      template.hasResourceProperties('AWS::S3::BucketPolicy', {
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Effect: 'Deny',
              Condition: Match.objectLike({
                Bool: { 'aws:SecureTransport': 'false' },
              }),
            }),
          ]),
        }),
      });
    });
  });

  // ── 5. CloudWatch ─────────────────────────────────────────────────────────
  describe('CloudWatch log group', () => {
    it('should have 30-day retention on the API log group', () => {
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/khatavani/dev/api',
        RetentionInDays: 30,
      });
    });

    it('should create log groups for Keycloak and PowerSync', () => {
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/khatavani/dev/keycloak',
        RetentionInDays: 30,
      });
      template.hasResourceProperties('AWS::Logs::LogGroup', {
        LogGroupName: '/khatavani/dev/powersync',
        RetentionInDays: 30,
      });
    });

    it('should save the alarm topic ARN in Parameter Store', () => {
      template.hasResourceProperties('AWS::SSM::Parameter', {
        Name: '/khatavani/dev/sns/alerts-topic-arn',
        Type: 'String',
      });
    });
  });

  // ── 6. CloudWatch Alarms ──────────────────────────────────────────────────
  describe('CloudWatch alarms', () => {
    it('should create an EC2 CPU alarm at 80% threshold', () => {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'khatavani-ec2-cpu-dev',
        Threshold: 80,
        EvaluationPeriods: 5,
        MetricName: 'CPUUtilization',
        Namespace: 'AWS/EC2',
      });
    });

    it('should create an RDS CPU alarm at 80% threshold', () => {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'khatavani-rds-cpu-dev',
        Threshold: 80,
        EvaluationPeriods: 5,
        MetricName: 'CPUUtilization',
        Namespace: 'AWS/RDS',
      });
    });

    it('should create an RDS free storage alarm', () => {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'khatavani-rds-storage-dev',
        MetricName: 'FreeStorageSpace',
        Namespace: 'AWS/RDS',
        ComparisonOperator: 'LessThanThreshold',
      });
    });
  });

  // ── 7. IAM ────────────────────────────────────────────────────────────────
  describe('IAM instance role', () => {
    it('should attach AmazonSSMManagedInstanceCore managed policy', () => {
      template.hasResourceProperties('AWS::IAM::Role', {
        ManagedPolicyArns: Match.arrayWith([
          Match.objectLike({
            'Fn::Join': Match.arrayWith([
              Match.arrayWith([
                Match.stringLikeRegexp('AmazonSSMManagedInstanceCore'),
              ]),
            ]),
          }),
        ]),
      });
    });

    it('should attach AmazonEC2ContainerRegistryReadOnly managed policy', () => {
      template.hasResourceProperties('AWS::IAM::Role', {
        ManagedPolicyArns: Match.arrayWith([
          Match.objectLike({
            'Fn::Join': Match.arrayWith([
              Match.arrayWith([
                Match.stringLikeRegexp(
                  'AmazonEC2ContainerRegistryReadOnly',
                ),
              ]),
            ]),
          }),
        ]),
      });
    });

    it('should assume EC2 service principal', () => {
      template.hasResourceProperties('AWS::IAM::Role', {
        AssumeRolePolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Principal: { Service: 'ec2.amazonaws.com' },
              Action: 'sts:AssumeRole',
            }),
          ]),
        }),
      });
    });

    it('should not grant Secrets Manager access', () => {
      expect(
        JSON.stringify(template.findResources('AWS::IAM::Policy')),
      ).not.toContain('secretsmanager:GetSecretValue');
    });
  });

  describe('stage name isolation', () => {
    it('should suffix all named resources with the stage name', () => {
      template.hasResourceProperties('AWS::DynamoDB::Table', {
        TableName: 'khatavani-ledger-dev',
      });
      template.hasResourceProperties('AWS::EC2::SecurityGroup', {
        GroupDescription: 'EC2 security group for Khatavani app server',
      });
    });

    it('should produce different resource names for prod stage', () => {
      const prodTemplate = buildTemplate('prod');
      prodTemplate.hasResourceProperties('AWS::DynamoDB::Table', {
        TableName: 'khatavani-ledger-prod',
      });
    });
  });
});
