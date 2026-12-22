import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { main } from '../bin/sandbox';
import { SandboxAws } from '../lib/sandbox-aws';
import * as cost from '../lib/sandbox-cost';
import * as lifecycle from '../lib/sandbox-lifecycle';

const mockFiles = new Map<string, string>();
let mockPhrase = 'PROVISION SANDBOX';
jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  existsSync: jest.fn((path: string) => mockFiles.has(path)),
  readFileSync: jest.fn((path: string) => {
    const value = mockFiles.get(path);
    if (value === undefined) throw new Error('Private input is missing.');
    return value;
  }),
  writeFileSync: jest.fn((path: string, value: string) => mockFiles.set(path, value)),
  mkdirSync: jest.fn(),
  openSync: jest.fn(() => 1),
  closeSync: jest.fn(),
  unlinkSync: jest.fn(),
  readSync: jest.fn((_fd: number, buffer: Buffer) => {
    buffer.write(mockPhrase);
    return Buffer.byteLength(mockPhrase);
  }),
}));
jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));

const privateDirectory = resolve(__dirname, '..', '..', '..', '.sandbox');
const fixtureTemplate = {
  Resources: {
    Compute: {
      Type: 'AWS::EC2::Instance',
      Properties: {
        InstanceType: 't3.small',
        BlockDeviceMappings: [
          {
            Ebs: { VolumeType: 'gp3', VolumeSize: 8, DeleteOnTermination: true },
          },
        ],
      },
    },
    Database: {
      Type: 'AWS::RDS::DBInstance',
      Properties: {
        DBInstanceClass: 'db.t3.micro',
        Engine: 'postgres',
        MultiAZ: false,
        AllocatedStorage: '20',
        StorageType: 'gp2',
      },
    },
  },
};
const state: lifecycle.State = {
  stackId: 'test-stack',
  account: '000000000000',
  status: 'created',
  createdAt: '2026-12-21T23:00:00Z',
  operationId: 'test-operation',
  resources: [],
  volumeIds: [],
  templateSha256: 'test-template',
  deployedTemplateSha256: 'test-template',
};
const outputs = [
  ...['EcrRepositoryUri', 'StackName', 'Region', 'StageName'].map((OutputKey) => ({
    OutputKey,
    OutputValue: 'synthetic',
  })),
  ...[
    'Ec2InstanceId',
    'Ec2PublicIp',
    'RdsEndpoint',
    'RdsPort',
    'LedgerTableName',
    'AssetsBucketName',
  ].map((name) => ({
    OutputKey: name,
    ExportName: `Khatavani${name}-sandbox`,
    OutputValue: 'synthetic',
  })),
];

describe('sandbox npm command boundary', () => {
  const originalArgv = process.argv;
  const originalTTY = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  const originalCI = process.env['CI'];
  const originalActions = process.env['GITHUB_ACTIONS'];

  function run(...args: string[]): void {
    process.argv = ['node', 'sandbox.ts', ...args];
    main();
  }

  function file(name: string, value: unknown): void {
    mockFiles.set(join(privateDirectory, name), JSON.stringify(value));
  }

  beforeEach(() => {
    jest.restoreAllMocks();
    mockFiles.clear();
    mockPhrase = 'PROVISION SANDBOX';
    delete process.env['CI'];
    delete process.env['GITHUB_ACTIONS'];
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
    jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    jest.spyOn(cost, 'offlineTemplate').mockReturnValue(fixtureTemplate);
    jest.spyOn(SandboxAws.prototype, 'inventory').mockReturnValue(null);
    jest
      .spyOn(SandboxAws.prototype, 'call')
      .mockImplementation((service) =>
        service === 'sts' ? { Account: state.account } : { Stacks: [{ Outputs: outputs }] },
      );
    jest
      .spyOn(lifecycle, 'provision')
      .mockImplementation((_cloud, _store, _report, _account, _approval, confirm) => {
        confirm();
        return state;
      });
    jest
      .spyOn(lifecycle, 'teardown')
      .mockImplementation((_cloud, _store, _account, _approval, confirm) => {
        confirm();
        return { ...state, status: 'deleted' };
      });
    jest.mocked(spawnSync).mockReset().mockReturnValue({
      pid: 1,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    file(join('cdk.out', `${cost.stackName}.template.json`), fixtureTemplate);
    file('operation.json', { operationId: 'test-operation' });
    file('approved.json', { approved: true });
  });

  afterEach(() => {
    process.argv = originalArgv;
    if (originalTTY) Object.defineProperty(process.stdin, 'isTTY', originalTTY);
    else Reflect.deleteProperty(process.stdin, 'isTTY');
    if (originalCI === undefined) delete process.env['CI'];
    else process.env['CI'] = originalCI;
    if (originalActions === undefined) delete process.env['GITHUB_ACTIONS'];
    else process.env['GITHUB_ACTIONS'] = originalActions;
    jest.restoreAllMocks();
  });

  it('creates an offline private estimate without touching AWS and applies assumed credit expiry', () => {
    run(
      'cost',
      '--stage',
      'sandbox',
      '--hours',
      '176',
      '--credit-usd',
      '100',
      '--daily-hours',
      '8',
      '--credit-expires',
      '2026-12-22',
    );
    const report = cost.record(JSON.parse(mockFiles.get(join(privateDirectory, 'estimate.json'))!));
    expect(report['mode']).toBe('offline-not-deployable');
    expect(report['baselineMicrousd']).toBe('8417623');
    expect(report['baselineOnlyRunwayUpperBoundCalendarDaysIfUsedEveryDay']).toBeLessThanOrEqual(1);
    expect(spawnSync).not.toHaveBeenCalled();
    expect(jest.spyOn(SandboxAws.prototype, 'call').mock.calls).toHaveLength(0);
  });

  it('prepares live scope-bound but unapproved examples and explicitly selects the profile', () => {
    run('cost', '--stage', 'sandbox', '--live', '--profile', 'owner');
    const example = cost.record(
      JSON.parse(mockFiles.get(join(privateDirectory, 'approval-up.example.json'))!),
    );
    expect(example['approved']).toBe(false);
    expect(example['accountVerified']).toBe(false);
    expect(example['account']).toBe(state.account);
    expect(example['scopeSha256']).toHaveLength(64);
    expect(example['maxBaselineUsd']).toBe('0.382620');
    expect(example).not.toHaveProperty('maxBaselineMicrousd');
    expect(spawnSync).toHaveBeenCalled();
    const options: unknown = jest.mocked(spawnSync).mock.calls[0]?.[2];
    expect(cost.record(cost.record(options)['env'])['AWS_PROFILE']).toBe('owner');
  });

  it('persists confirmed provision outputs and separately confirms teardown', () => {
    run('up', '--stage', 'sandbox', '--approval', '.sandbox/approved.json');
    expect(lifecycle.provision).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(join(privateDirectory, 'outputs.json'))).toBe(true);
    mockPhrase = 'DESTROY SANDBOX';
    run('down', '--stage', 'sandbox', '--approval', '.sandbox/approved.json');
    expect(lifecycle.teardown).toHaveBeenCalledTimes(1);
    expect(jest.spyOn(process.stdout, 'write').mock.calls).toContainEqual([
      expect.stringContaining('zero billing is not guaranteed'),
    ]);
  });

  it('prepares existing-stack accrued bounds and teardown approval only with matching private provenance', () => {
    file('inventory.json', state);
    jest.spyOn(SandboxAws.prototype, 'inventory').mockReturnValue(state);
    run('cost', '--stage', 'sandbox', '--live');
    expect(mockFiles.has(join(privateDirectory, 'approval-down.example.json'))).toBe(true);
    const report = cost.record(JSON.parse(mockFiles.get(join(privateDirectory, 'estimate.json'))!));
    expect(report['accruedWarning']).toEqual(expect.stringContaining('Not actual billed cost'));
    file('inventory.json', { ...state, stackId: 'different' });
    expect(() => run('cost', '--stage', 'sandbox', '--live')).toThrow('adopted');
  });

  it.each([
    ['cost'],
    ['cost', '--stage', 'prod'],
    ['unknown'],
    ['cost', '--stage'],
    ['cost', '--stage', 'sandbox', '--stage', 'sandbox'],
    ['cost', '--other'],
    ['cost', '--stage', 'sandbox', '--profile', 'invalid profile'],
    ['cost', '--stage', 'sandbox', '--hours', '1.5'],
    ['cost', '--stage', 'sandbox', '--credit-expires', 'invalid'],
    ['cost', '--stage', 'sandbox', '--credit-expires', '2026-02-31'],
  ])('refuses invalid command arguments %j', (...args) => {
    expect(() => run(...args)).toThrow();
    expect(lifecycle.provision).not.toHaveBeenCalled();
    expect(lifecycle.teardown).not.toHaveBeenCalled();
  });

  it('rejects lifecycle commands in CI/noninteractive sessions before AWS access', () => {
    process.env['CI'] = 'true';
    expect(() => run('up', '--stage', 'sandbox')).toThrow('forbidden');
    delete process.env['CI'];
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: false });
    expect(() => run('down', '--stage', 'sandbox')).toThrow('forbidden');
    expect(jest.spyOn(SandboxAws.prototype, 'call').mock.calls).toHaveLength(0);
  });

  it('rejects absent or malformed private approvals, declined confirmation, and missing deployment outputs', () => {
    expect(() => run('up', '--stage', 'sandbox')).toThrow('approval');
    expect(() => run('down', '--stage', 'sandbox')).toThrow('approval');
    mockFiles.set(join(privateDirectory, 'approved.json'), 'SECRET_NOT_JSON');
    expect(() => run('up', '--stage', 'sandbox', '--approval', '.sandbox/approved.json')).toThrow(
      'contents are not logged',
    );
    file('approved.json', {});
    mockPhrase = 'NO';
    expect(() => run('up', '--stage', 'sandbox', '--approval', '.sandbox/approved.json')).toThrow(
      'declined',
    );
    mockPhrase = 'PROVISION SANDBOX';
    jest
      .spyOn(SandboxAws.prototype, 'call')
      .mockImplementation((service) =>
        service === 'sts' ? { Account: state.account } : { Stacks: [{ Outputs: [] }] },
      );
    expect(() => run('up', '--stage', 'sandbox', '--approval', '.sandbox/approved.json')).toThrow(
      'outputs are incomplete',
    );
    jest
      .spyOn(SandboxAws.prototype, 'call')
      .mockImplementation((service) =>
        service === 'sts'
          ? { Account: state.account }
          : { Stacks: [{ Outputs: outputs.slice(0, 4) }] },
      );
    expect(() => run('up', '--stage', 'sandbox', '--approval', '.sandbox/approved.json')).toThrow(
      'dynamic resource outputs',
    );
  });

  it('surfaces unusable AWS identity, synthesis failure, and missing executables', () => {
    jest.spyOn(SandboxAws.prototype, 'call').mockReturnValue({ Account: 'invalid' });
    expect(() => run('cost', '--stage', 'sandbox', '--live')).toThrow('identity');
    jest.spyOn(SandboxAws.prototype, 'call').mockReturnValue({ Account: state.account });
    jest
      .mocked(spawnSync)
      .mockReturnValue({ pid: 1, output: [], stdout: '', stderr: '', status: 1, signal: null });
    expect(() => run('cost', '--stage', 'sandbox', '--live')).toThrow('synthesis failed');
    jest.mocked(spawnSync).mockReturnValue({
      pid: 1,
      output: [],
      stdout: '',
      stderr: '',
      status: null,
      signal: null,
      error: new Error('missing'),
    });
    expect(() => run('cost', '--stage', 'sandbox', '--live')).toThrow('could not start');
  });

  it('does not read credentials for help and refuses malformed inventory state', () => {
    run('--help');
    run('cost', '--help');
    expect(jest.spyOn(SandboxAws.prototype, 'call').mock.calls).toHaveLength(0);
    file('inventory.json', { ...state, status: 'invalid' });
    expect(() => run('cost', '--stage', 'sandbox')).toThrow('Invalid private sandbox inventory');
    file('inventory.json', { ...state, volumeIds: null });
    expect(() => run('cost', '--stage', 'sandbox')).toThrow('volume inventory');
  });
});
