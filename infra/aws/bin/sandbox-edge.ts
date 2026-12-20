#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';

import { SandboxEdgeStack } from '../lib/sandbox-edge-stack';

const account = process.env['CDK_DEFAULT_ACCOUNT'];
if (!account || !/^[0-9]{12}$/.test(account)) {
  throw new Error('CDK_DEFAULT_ACCOUNT must be set to a 12-digit AWS account ID.');
}

const region = process.env['CDK_DEFAULT_REGION'];
if (region && region !== 'us-east-2') {
  throw new Error('The sandbox edge stack must be synthesized in us-east-2.');
}

const app = new cdk.App();
new SandboxEdgeStack(app, 'KhatavaniSandboxEdge', {
  env: { account, region: 'us-east-2' },
  description: 'Persistent shared sandbox edge; sandbox teardown must not remove it.',
});
