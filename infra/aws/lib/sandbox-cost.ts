import { createHash } from 'node:crypto';
import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { KhatavaniStack } from './khatavani-stack';

export const region = 'us-east-2';
export const stackName = 'KhatavaniStack-sandbox';

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected a JSON object.');
  }
  return value as Record<string, unknown>;
}

export function text(value: unknown): string {
  if (typeof value !== 'string' || !value) {
    throw new Error('Expected a nonempty string.');
  }
  return value;
}

export function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    throw new Error('Expected a JSON array.');
  }
  return value.map(record);
}

export function hash(value: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item: unknown) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const source = record(item);
          return Object.fromEntries(
            Object.keys(source)
              .sort()
              .map((key) => [key, source[key]]),
          );
        }
        return item;
      }),
    )
    .digest('hex');
}

export function offlineTemplate(): Record<string, unknown> {
  const account = '000000000000';
  const app = new cdk.App({
    context: {
      [`vpc-provider:account=${account}:filter.isDefault=true:region=${region}:returnAsymmetricSubnets=true`]:
        {
          vpcId: 'vpc-00000000000000000',
          vpcCidrBlock: '172.31.0.0/16',
          availabilityZones: [],
          subnetGroups: [
            {
              name: 'Public',
              type: 'Public',
              subnets: ['a', 'b'].map((zone) => ({
                subnetId: zone === 'a' ? 'subnet-00000000000000000' : 'subnet-00000000000000001',
                cidr: zone === 'a' ? '172.31.0.0/20' : '172.31.16.0/20',
                availabilityZone: `${region}${zone}`,
                routeTableId: 'rtb-00000000000000000',
              })),
            },
          ],
        },
    },
  });
  return record(
    Template.fromStack(
      new KhatavaniStack(app, stackName, {
        stageName: 'sandbox',
        env: { account, region },
      }),
    ).toJSON(),
  );
}

export interface CostReport {
  operationId?: string;
  region: string;
  hours: number;
  templateSha256: string;
  pricingAsOf: string;
  pricingSources: string[];
  baselineMicrousd: string;
  items: { resource: string; microusd: string }[];
  unknownCosts: string[];
  assumptions: string[];
}

const hourSeconds = 3600n;
const monthSeconds = 730n * hourSeconds;

function ceilDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function estimate(template: unknown, hours: number): CostReport {
  if (!Number.isSafeInteger(hours) || hours < 1 || hours > 730) {
    throw new Error('Hours must be an integer between 1 and 730.');
  }
  const resources = record(record(template)['Resources']);
  const seconds = BigInt(hours) * hourSeconds;
  const items: CostReport['items'] = [];
  const unknownCosts = new Set<string>();
  const unpricedTypes = new Set([
    'AWS::S3::Bucket',
    'AWS::DynamoDB::Table',
    'AWS::ECR::Repository',
    'AWS::Logs::LogGroup',
    'AWS::CloudWatch::Alarm',
    'AWS::SNS::Topic',
    'AWS::Lambda::Function',
  ]);
  const nonbillableTypes = new Set([
    'AWS::EC2::SecurityGroup',
    'AWS::EC2::SecurityGroupIngress',
    'AWS::EC2::LaunchTemplate',
    'AWS::IAM::Role',
    'AWS::IAM::Policy',
    'AWS::IAM::InstanceProfile',
    'AWS::S3::BucketPolicy',
    'AWS::SSM::Parameter',
    'AWS::CDK::Metadata',
    'AWS::Lambda::Permission',
    'AWS::RDS::DBSubnetGroup',
    'AWS::SNS::TopicPolicy',
  ]);
  for (const [logicalId, value] of Object.entries(resources)) {
    const resource = record(value);
    const type = text(resource['Type']);
    const properties = record(resource['Properties'] ?? {});
    if (type === 'AWS::EC2::Instance') {
      if (properties['InstanceType'] !== 't3.small') {
        throw new Error('Only the approved t3.small sandbox compute is priced.');
      }
      const devices = records(properties['BlockDeviceMappings']);
      if (devices.length !== 1) throw new Error('Unpriced EC2 block device configuration.');
      const ebs = record(devices[0]?.['Ebs']);
      if (
        ebs['VolumeSize'] !== 8 ||
        ebs['VolumeType'] !== 'gp3' ||
        ebs['DeleteOnTermination'] !== true
      ) {
        throw new Error('Unapproved sandbox root volume configuration.');
      }
      items.push(
        { resource: `${logicalId}: compute`, microusd: (20800n * BigInt(hours)).toString() },
        {
          resource: `${logicalId}: public IPv4 assumption`,
          microusd: (5000n * BigInt(hours)).toString(),
        },
        {
          resource: `${logicalId}: 8 GiB gp3`,
          microusd: ceilDivide(80000n * 8n * seconds, monthSeconds).toString(),
        },
      );
    } else if (type === 'AWS::RDS::DBInstance') {
      if (
        properties['DBInstanceClass'] !== 'db.t3.micro' ||
        properties['Engine'] !== 'postgres' ||
        properties['MultiAZ'] !== false ||
        properties['AllocatedStorage'] !== '20' ||
        properties['StorageType'] !== 'gp2'
      ) {
        throw new Error('Unpriced RDS configuration.');
      }
      items.push(
        { resource: `${logicalId}: compute`, microusd: (18000n * BigInt(hours)).toString() },
        {
          resource: `${logicalId}: 20 GiB gp2`,
          microusd: ceilDivide(115000n * 20n * seconds, monthSeconds).toString(),
        },
      );
      unknownCosts.add('Backup storage, RDS CPU surplus credits, and transfer.');
    } else if (unpricedTypes.has(type)) {
      unknownCosts.add(`${type}: usage-dependent charges are not included.`);
    } else if (type.startsWith('Custom::')) {
      unknownCosts.add(`${type}: custom resource effects and charges are not included.`);
    } else if (!nonbillableTypes.has(type)) {
      throw new Error(`Unsupported resource type: ${type}.`);
    }
  }
  if (!items.length) throw new Error('No priced sandbox resources found.');
  return {
    region,
    hours,
    templateSha256: hash(template),
    pricingAsOf: '2026-12-21',
    pricingSources: ['AmazonEC2', 'AmazonRDS', 'AmazonVPC'].map(
      (service) =>
        `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/${service}/current/${region}/index.csv`,
    ),
    baselineMicrousd: items.reduce((sum, item) => sum + BigInt(item.microusd), 0n).toString(),
    items,
    unknownCosts: [...unknownCosts],
    assumptions: [
      'USD gross list-price baseline, not actual billing or a complete quote; no discounts assumed.',
      'Rates retrieved 2026-12-21, effective 2026-12-01; review current pricing before approval.',
      'One public IPv4; no NAT Gateway or load balancer; allocated storage prorated using 730 hours/month.',
      'Hours include creation, setup, running, and deletion time. Taxes and other account spend excluded.',
    ],
  };
}

export function formatUsd(microUsd: string): string {
  const amount = BigInt(microUsd);
  return `${amount / 1000000n}.${(amount % 1000000n).toString().padStart(6, '0')}`;
}

export function microusd(value: string): bigint {
  const parts = value.split('.');
  const whole = parts[0] ?? '';
  const fraction = parts[1] ?? '';
  if (
    parts.length > 2 ||
    !/^\d+$/.test(whole) ||
    (parts.length === 2 && !/^\d{1,6}$/.test(fraction))
  ) {
    throw new Error('USD amount must have at most six decimal places.');
  }
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}

export function deploymentEstimate(
  template: unknown,
  monthlyUsageUsd: string,
): { report: CostReport; usageMicrousd: string; totalMicrousd: string; belowThreshold: boolean } {
  const resources = Object.values(record(record(template)['Resources'])).map(record);
  if (
    resources.filter((resource) => resource['Type'] === 'AWS::EC2::Instance').length !== 1 ||
    resources.filter((resource) => resource['Type'] === 'AWS::RDS::DBInstance').length !== 1
  ) {
    throw new Error('Sandbox deployment estimate requires exactly one EC2 instance and one RDS instance.');
  }
  const report = estimate(template, 730);
  const usage = microusd(monthlyUsageUsd);
  const total = BigInt(report.baselineMicrousd) + usage;
  return {
    report,
    usageMicrousd: usage.toString(),
    totalMicrousd: total.toString(),
    belowThreshold: total < 50000000n,
  };
}

export function runway(report: CostReport, balanceUsd: string, dailyHours: number): string {
  const daily = BigInt(estimateFromHourlyReport(report, dailyHours));
  return (microusd(balanceUsd) / daily).toString();
}

function estimateFromHourlyReport(report: CostReport, hours: number): string {
  if (!Number.isSafeInteger(hours) || hours < 1 || hours > 24) {
    throw new Error('Daily hours must be an integer between 1 and 24.');
  }
  return ceilDivide(
    BigInt(report.baselineMicrousd) * BigInt(hours),
    BigInt(report.hours),
  ).toString();
}
