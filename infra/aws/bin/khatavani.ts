#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as dotenv from 'dotenv';

import { KhatavaniStack } from '../lib/khatavani-stack';

dotenv.config({ path: '.env.local' });

const app = new cdk.App();

// ── Stage resolution ──────────────────────────────────────────────────────────
// Priority order:
//   1. CDK context: `cdk deploy -c stageName=prod`
//   2. Environment variable: STAGE_NAME=prod cdk deploy
//   3. Default: "dev"
const stageName: string =
  (app.node.tryGetContext('stageName') as string | undefined) ??
  process.env['STAGE_NAME'] ??
  'dev';

if (stageName !== 'dev' && stageName !== 'prod' && stageName !== 'sandbox') {
  throw new Error(
    `Invalid stageName "${stageName}". Must be "dev", "prod", or "sandbox". ` +
      'Pass via: cdk deploy -c stageName=dev',
  );
}

// ── Account / Region ──────────────────────────────────────────────────────────
// Sourced from environment variables set by the CI pipeline or the developer's
// shell. Never hardcoded.
//
// Set these before running cdk commands:
//   export CDK_DEFAULT_ACCOUNT=123456789012
//   export CDK_DEFAULT_REGION=ap-south-1
//
// Or use an AWS profile:
//   AWS_PROFILE=khatavani cdk deploy
const account = process.env['CDK_DEFAULT_ACCOUNT'] ?? process.env['AWS_ACCOUNT_ID'];
const region =
  process.env['CDK_DEFAULT_REGION'] ??
  process.env['AWS_REGION'] ??
  (stageName === 'sandbox' ? 'us-east-2' : 'ap-south-1');
const sshCidr = process.env['SSH_CIDR'];

if (!account) {
  throw new Error(
    'CDK_DEFAULT_ACCOUNT environment variable is not set. ' +
      'Export your AWS account ID before running cdk commands: ' +
      'export CDK_DEFAULT_ACCOUNT=123456789012',
  );
}

// ── Stack instantiation ───────────────────────────────────────────────────────
new KhatavaniStack(app, `KhatavaniStack-${stageName}`, {
  stageName,
  env: {
    account,
    region,
  },
  ...(sshCidr ? { sshCidr } : {}),
  description:
    `Khatavani infrastructure - ${stageName} stage. ` +
    `EC2 ${stageName === 'sandbox' ? 't3.small' : 't2.micro'} + RDS PostgreSQL t3.micro + DynamoDB + S3 + CloudWatch.`,
  tags: {
    Project: 'Khatavani',
    Stage: stageName,
    ManagedBy: stageName === 'sandbox' ? 'khatavani-sandbox-cli' : 'aws-cdk',
    // Cost allocation tag — required to track free-tier usage per stage
    CostCenter: `khatavani-${stageName}`,
  },
});
