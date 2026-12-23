import { spawnSync } from 'node:child_process';
import { main } from '../bin/sandbox-preflight';

jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));

describe('sandbox discovery command', () => {
  const originalRole = process.env['SANDBOX_READ_ROLE_ARN'];

  beforeEach(() => {
    jest.mocked(spawnSync).mockReset();
  });

  afterEach(() => {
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
});
