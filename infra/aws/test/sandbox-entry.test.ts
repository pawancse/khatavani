import { KhatavaniStack } from '../lib/khatavani-stack';

let mockStage: string | undefined;
jest.mock('aws-cdk-lib', () => ({
  App: jest.fn(() => ({ node: { tryGetContext: (): string | undefined => mockStage } })),
}));
jest.mock('../lib/khatavani-stack', () => ({ KhatavaniStack: jest.fn() }));
jest.mock('dotenv', () => ({ config: jest.fn() }));

describe('CDK sandbox stage entrypoint', () => {
  const keys = [
    'STAGE_NAME',
    'CDK_DEFAULT_ACCOUNT',
    'AWS_ACCOUNT_ID',
    'CDK_DEFAULT_REGION',
    'AWS_REGION',
    'SSH_CIDR',
  ];
  const original = new Map(keys.map((key) => [key, process.env[key]]));

  beforeEach(() => {
    jest.clearAllMocks();
    mockStage = undefined;
    for (const key of keys) delete process.env[key];
    process.env['CDK_DEFAULT_ACCOUNT'] = '000000000000';
  });

  afterEach(() => {
    for (const key of keys) {
      const value = original.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  function load(): void {
    jest.isolateModules(() => {
      require('../bin/khatavani');
    });
  }

  it('preserves the existing dev default and region', () => {
    load();
    expect(KhatavaniStack).toHaveBeenCalledWith(
      expect.anything(),
      'KhatavaniStack-dev',
      expect.objectContaining({
        stageName: 'dev',
        env: { account: '000000000000', region: 'ap-south-1' },
      }),
    );
  });

  it('selects Ohio for explicit sandbox and distinguishes its management tag', () => {
    mockStage = 'sandbox';
    load();
    expect(KhatavaniStack).toHaveBeenCalledWith(
      expect.anything(),
      'KhatavaniStack-sandbox',
      expect.objectContaining({
        env: { account: '000000000000', region: 'us-east-2' },
      }),
    );
    expect(jest.mocked(KhatavaniStack).mock.calls[0]?.[2].tags?.['ManagedBy']).toBe(
      'khatavani-sandbox-cli',
    );
    expect(jest.mocked(KhatavaniStack).mock.calls[0]?.[2].description).toEqual(
      expect.stringMatching(/^[ -~]+$/),
    );
  });

  it('honors context before environment and preserves explicitly configured values', () => {
    mockStage = 'prod';
    process.env['STAGE_NAME'] = 'dev';
    process.env['CDK_DEFAULT_REGION'] = 'us-east-2';
    process.env['SSH_CIDR'] = '203.0.113.1/32';
    load();
    expect(KhatavaniStack).toHaveBeenCalledWith(
      expect.anything(),
      'KhatavaniStack-prod',
      expect.objectContaining({
        stageName: 'prod',
        sshCidr: '203.0.113.1/32',
        env: { account: '000000000000', region: 'us-east-2' },
      }),
    );
  });

  it('accepts environment stage/account/region without reading private dotenv data', () => {
    process.env['STAGE_NAME'] = 'sandbox';
    delete process.env['CDK_DEFAULT_ACCOUNT'];
    process.env['AWS_ACCOUNT_ID'] = '000000000000';
    process.env['AWS_REGION'] = 'us-east-2';
    load();
    expect(KhatavaniStack).toHaveBeenCalledWith(
      expect.anything(),
      'KhatavaniStack-sandbox',
      expect.anything(),
    );
  });

  it('refuses unknown stages and absent account information before instantiation', () => {
    mockStage = 'unknown';
    expect(load).toThrow('Invalid stageName');
    mockStage = 'sandbox';
    delete process.env['CDK_DEFAULT_ACCOUNT'];
    expect(load).toThrow('account ID');
    expect(KhatavaniStack).not.toHaveBeenCalled();
  });
});
