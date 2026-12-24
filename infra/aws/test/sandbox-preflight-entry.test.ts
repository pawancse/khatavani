import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../bin/sandbox-preflight';
import * as preflight from '../lib/sandbox-preflight';

jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));

describe('sandbox discovery command', () => {
  const originalRole = process.env['SANDBOX_READ_ROLE_ARN'];

  beforeEach(() => {
    jest.mocked(spawnSync).mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalRole === undefined) delete process.env['SANDBOX_READ_ROLE_ARN'];
    else process.env['SANDBOX_READ_ROLE_ARN'] = originalRole;
  });

  it('refuses to call AWS without a valid expected role', () => {
    delete process.env['SANDBOX_READ_ROLE_ARN'];
    expect(() => main()).toThrow('valid sandbox read-role');
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it('surfaces AWS read failures without printing the response', () => {
    process.env['SANDBOX_READ_ROLE_ARN'] = 'arn:aws:iam::000000000000:role/read-role';
    jest.mocked(spawnSync).mockReturnValue({
      pid: 1,
      output: [],
      stdout: '',
      stderr: 'private error details',
      status: 1,
      signal: null,
    });
    expect(() => main()).toThrow('AWS sts get-caller-identity failed');
    expect(() => main()).not.toThrow('private error details');
  });

  it('rejects invalid AWS JSON rather than continuing', () => {
    process.env['SANDBOX_READ_ROLE_ARN'] = 'arn:aws:iam::000000000000:role/read-role';
    jest.mocked(spawnSync).mockReturnValue({
      pid: 1,
      output: [],
      stdout: 'not JSON',
      stderr: '',
      status: 0,
      signal: null,
    });
    expect(() => main()).toThrow('returned invalid JSON');
  });

  it('reports a confirmed missing sandbox as not running without disclosing details', () => {
    process.env['SANDBOX_READ_ROLE_ARN'] = 'arn:aws:iam::000000000000:role/read-role';
    const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    jest.mocked(spawnSync)
      .mockReturnValueOnce({
        pid: 1, output: [], status: 0, signal: null, stderr: '',
        stdout: JSON.stringify({
          Account: '000000000000',
          Arn: 'arn:aws:sts::000000000000:assumed-role/read-role/session',
        }),
      })
      .mockReturnValueOnce({
        pid: 1, output: [], status: 1, signal: null, stdout: '',
        stderr: 'An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id KhatavaniStack-sandbox does not exist',
      });
    main(['--status']);
    expect(stdout).toHaveBeenCalledWith('not-running\n');
  });

  it('does not turn denied or malformed stack reads into a skipped deployment', () => {
    process.env['SANDBOX_READ_ROLE_ARN'] = 'arn:aws:iam::000000000000:role/read-role';
    for (const stderr of [
      'An error occurred (AccessDenied) when calling the DescribeStacks operation',
      'An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id another-stack does not exist',
      'An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id KhatavaniStack-sandbox does not exist; permission denied',
    ]) {
      jest.mocked(spawnSync)
        .mockReturnValueOnce({
          pid: 1, output: [], status: 0, signal: null, stderr: '',
          stdout: JSON.stringify({
            Account: '000000000000',
            Arn: 'arn:aws:sts::000000000000:assumed-role/read-role/session',
          }),
        })
        .mockReturnValueOnce({ pid: 1, output: [], status: 1, signal: null, stdout: '', stderr });
      expect(() => main(['--status'])).toThrow('AWS cloudformation describe-stacks failed');
    }
  });

  it('refuses private resource output when the sandbox is not running', () => {
    jest.spyOn(preflight, 'checkSandboxInfrastructure').mockReturnValue(null);
    expect(() => main(['--output', 'unused'])).toThrow('no discovery output was written');
  });

  it('writes verified identifiers to an exclusive private file without printing them', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sandbox-discovery-test-'));
    const output = join(directory, 'resources.json');
    const resources: preflight.SandboxResources = {
      instanceId: 'i-synthetic',
      publicIp: '192.0.2.1',
      databaseEndpoint: 'db.example.test',
      databasePort: '5432',
      bucketName: 'synthetic-bucket',
      tableName: 'synthetic-table',
      repositoryUri: 'example.test/image',
    };
    const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    jest.spyOn(preflight, 'checkSandboxInfrastructure').mockReturnValue(resources);
    try {
      main(['--output', output]);
      expect(JSON.parse(readFileSync(output, 'utf8'))).toEqual(resources);
      if (process.platform !== 'win32') {
        expect(statSync(output).mode & 0o777).toBe(0o600);
      }
      expect(stdout.mock.calls.map(([value]) => value).join('')).not.toContain(resources.instanceId);
      expect(() => main(['--output', output])).toThrow('Unable to write private');
      expect(JSON.parse(readFileSync(output, 'utf8'))).toEqual(resources);
    } finally {
      rmSync(output, { force: true });
      rmdirSync(directory);
    }
  });

  it('rejects unknown and incomplete arguments before invoking AWS', () => {
    expect(() => main(['--output'])).toThrow('Usage');
    expect(() => main(['--other', 'value'])).toThrow('Usage');
    expect(spawnSync).not.toHaveBeenCalled();
  });
});
