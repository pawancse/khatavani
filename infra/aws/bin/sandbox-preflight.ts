import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { checkSandboxInfrastructure, AwsRead } from '../lib/sandbox-preflight';
import { region } from '../lib/sandbox-cost';

export function main(args: readonly string[] = []): void {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--output' || !args[1]?.trim())) {
    throw new Error('Usage: sandbox:preflight [--output PRIVATE_FILE]');
  }
  const outputPath = args[1];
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
  const resources = checkSandboxInfrastructure(read, role);
  if (outputPath) {
    try {
      writeFileSync(outputPath, `${JSON.stringify(resources)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
        throw new Error(`Unable to write private sandbox discovery output (${error.code}).`);
      }
      throw error;
    }
  }
  process.stdout.write(
    'Sandbox infrastructure discovery passed. Ownership, data classification, runtime configuration, DNS/TLS, and deployment authorization remain unverified.\n',
  );
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Sandbox infrastructure discovery failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
