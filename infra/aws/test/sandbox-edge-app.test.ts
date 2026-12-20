import { statSync } from 'fs';

describe('sandbox edge CDK app', () => {
  const originalAccount = process.env['CDK_DEFAULT_ACCOUNT'];
  const originalRegion = process.env['CDK_DEFAULT_REGION'];

  afterEach(() => {
    if (originalAccount === undefined) delete process.env['CDK_DEFAULT_ACCOUNT'];
    else process.env['CDK_DEFAULT_ACCOUNT'] = originalAccount;
    if (originalRegion === undefined) delete process.env['CDK_DEFAULT_REGION'];
    else process.env['CDK_DEFAULT_REGION'] = originalRegion;
    jest.resetModules();
  });

  it('rejects a missing or invalid account', () => {
    delete process.env['CDK_DEFAULT_ACCOUNT'];
    expect(() => require('../bin/sandbox-edge')).toThrow('12-digit AWS account ID');
    jest.resetModules();
    process.env['CDK_DEFAULT_ACCOUNT'] = 'invalid';
    expect(() => require('../bin/sandbox-edge')).toThrow('12-digit AWS account ID');
  });

  it('rejects a region other than the approved sandbox region', () => {
    process.env['CDK_DEFAULT_ACCOUNT'] = '123456789012';
    process.env['CDK_DEFAULT_REGION'] = 'ap-south-1';
    expect(() => require('../bin/sandbox-edge')).toThrow('must be synthesized in us-east-2');
  });

  it('accepts the approved sandbox region and defaults to it when absent', () => {
    process.env['CDK_DEFAULT_ACCOUNT'] = '123456789012';
    process.env['CDK_DEFAULT_REGION'] = 'us-east-2';
    expect(() => require('../bin/sandbox-edge')).not.toThrow();
    jest.resetModules();
    delete process.env['CDK_DEFAULT_REGION'];
    expect(() => require('../bin/sandbox-edge')).not.toThrow();
  });

  it('synthesizes without bootstrap roles, an asset manifest, or a bootstrap version rule', () => {
    process.env['CDK_DEFAULT_ACCOUNT'] = '123456789012';
    process.env['CDK_DEFAULT_REGION'] = 'us-east-2';
    const { app }: typeof import('../bin/sandbox-edge') = require('../bin/sandbox-edge');
    const assembly = app.synth();
    const artifact = assembly.getStackArtifact('KhatavaniSandboxEdge');

    expect(artifact.assumeRoleArn).toBeUndefined();
    expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
    expect(artifact.requiresBootstrapStackVersion).toBeUndefined();
    expect(artifact.template.Parameters).not.toHaveProperty('BootstrapVersion');
    expect(artifact.template.Rules ?? {}).not.toHaveProperty('CheckBootstrapVersion');
    expect(assembly.artifacts.filter((item) => item.manifest.type === 'cdk:asset-manifest'))
      .toHaveLength(0);
    expect(statSync(artifact.templateFullPath).size).toBeLessThanOrEqual(51_200);
  });

  it('rejects file and Docker assets until their deployment strategy is approved', () => {
    process.env['CDK_DEFAULT_ACCOUNT'] = '123456789012';
    process.env['CDK_DEFAULT_REGION'] = 'us-east-2';
    const { stack }: typeof import('../bin/sandbox-edge') = require('../bin/sandbox-edge');

    expect(() => stack.synthesizer.addFileAsset({ sourceHash: 'test' }))
      .toThrow('does not support CDK file assets');
    expect(() => stack.synthesizer.addDockerImageAsset({ sourceHash: 'test' }))
      .toThrow('does not support CDK Docker image assets');
  });
});
