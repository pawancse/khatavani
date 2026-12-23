import { spawnSync } from 'node:child_process';
import { checkSandboxInfrastructure, AwsRead } from '../lib/sandbox-preflight';
import { region } from '../lib/sandbox-cost';

export function main(): void {
  const role = process.env['SANDBOX_READ_ROLE_ARN'] ?? '';

  const read: AwsRead = (service, operation, args) => {
    const result = spawnSync(
      'aws',
      [service, operation, ...args, '--region', region, '--output', 'json', '--no-cli-pager'],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    );
    if (result.error || result.status !== 0) {
      throw new Error(
        `AWS ${service} ${operation} failed; verify read permissions and target status.`,
      );
    }
    if (!result.stdout.trim()) return {};
    try {
      return JSON.parse(result.stdout) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new Error(`AWS ${service} ${operation} returned invalid JSON.`);
      throw error;
    }
  };
  checkSandboxInfrastructure(read, role);
  process.stdout.write(
    'Sandbox infrastructure discovery passed. Ownership, data classification, runtime configuration, DNS/TLS, and deployment authorization remain unverified.\n',
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Sandbox infrastructure discovery failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
