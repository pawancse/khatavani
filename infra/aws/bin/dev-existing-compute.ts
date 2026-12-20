#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { DevExistingComputeStack } from '../lib/dev-existing-compute-stack';

const account = process.env['CDK_DEFAULT_ACCOUNT'];
const region = process.env['CDK_DEFAULT_REGION'];
const vpcId = process.env['DEV_VPC_ID'];

if (!account || !vpcId || region !== 'us-east-2') {
  throw new Error(
    'Set CDK_DEFAULT_ACCOUNT, CDK_DEFAULT_REGION=us-east-2, and DEV_VPC_ID ' +
      'to the existing dev instance VPC before using this stack.',
  );
}

const app = new cdk.App();

new DevExistingComputeStack(app, 'KhatavaniExistingComputeDev', {
  env: { account, region },
  vpcId,
  tags: { Project: 'Khatavani', Stage: 'dev', ManagedBy: 'aws-cdk' },
});
