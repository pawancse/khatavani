import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Execute, SandboxAws } from '../lib/sandbox-aws';
import {
  estimate,
  formatUsd,
  hash,
  offlineTemplate,
  record,
  records,
  region,
  runway,
  stackName,
  text,
} from '../lib/sandbox-cost';
import { inventoryHash, provision, State, Store, teardown } from '../lib/sandbox-lifecycle';

const root = resolve(__dirname, '..', '..', '..');
const privateDirectory = join(root, '.sandbox');
const assembly = join(privateDirectory, 'cdk.out');

function writePrivate(name: string, value: unknown): void {
  writeFileSync(join(privateDirectory, name), JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
  });
}

function readJson(path: string): unknown {
  const contents = readFileSync(path, 'utf8');
  try {
    return JSON.parse(contents);
  } catch (error) {
    if (error instanceof SyntaxError)
      throw new Error('Invalid JSON in a private input file; contents are not logged.');
    throw error;
  }
}

function readState(): State | null {
  const path = join(privateDirectory, 'inventory.json');
  if (!existsSync(path)) return null;
  const value = record(readJson(path));
  const status = value['status'];
  if (status !== 'created' && status !== 'deleted' && status !== 'partial') {
    throw new Error('Invalid private sandbox inventory.');
  }
  if (!Array.isArray(value['volumeIds'])) throw new Error('Invalid private volume inventory.');
  return {
    status,
    account: text(value['account']),
    stackId: text(value['stackId']),
    createdAt: text(value['createdAt']),
    templateSha256: text(value['templateSha256']),
    deployedTemplateSha256: text(value['deployedTemplateSha256']),
    operationId: text(value['operationId']),
    volumeIds: value['volumeIds'].map(text),
    resources: records(value['resources']).map((resource) => ({
      logicalId: text(resource['logicalId']),
      physicalId: text(resource['physicalId']),
      type: text(resource['type']),
    })),
  };
}

function confirm(action: string): void {
  if (!process.stdin.isTTY || process.env['CI'] || process.env['GITHUB_ACTIONS']) {
    throw new Error('Lifecycle writes require an operator terminal; CI execution is forbidden.');
  }
  const phrase = `${action.toUpperCase()} SANDBOX`;
  process.stdout.write(`Separate operator confirmation required. Type "${phrase}": `);
  const buffer = Buffer.alloc(256);
  const bytes = readSync(0, buffer, 0, buffer.length, null);
  if (buffer.subarray(0, bytes).toString('utf8').trim() !== phrase) {
    throw new Error('Confirmation declined; no lifecycle write performed.');
  }
}

export function main(): void {
  const [action, ...args] = process.argv.slice(2);
  if (args.includes('--help') || action === '--help') {
    process.stdout.write(
      'npm run aws:cost|aws:up|aws:down -- --stage sandbox [--hours 8] [--live] [--profile NAME] [--approval PATH]\nCost only: [--credit-usd AMOUNT --daily-hours 8 --credit-expires YYYY-MM-DD]\n',
    );
    return;
  }
  if (!['cost', 'up', 'down'].includes(action ?? '')) throw new Error('Choose cost, up, or down.');
  const options = new Map<string, string>();
  let live = false;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--live') {
      live = true;
      continue;
    }
    if (
      !flag ||
      ![
        '--stage',
        '--hours',
        '--profile',
        '--approval',
        '--credit-usd',
        '--daily-hours',
        '--credit-expires',
      ].includes(flag)
    ) {
      throw new Error('Unknown command option.');
    }
    const value = args[++index];
    if (!value || value.startsWith('--') || options.has(flag))
      throw new Error('Missing or duplicate command option.');
    options.set(flag, value);
  }
  if (options.get('--stage') !== 'sandbox')
    throw new Error('An explicit --stage sandbox is required; other environments are forbidden.');
  if (
    action !== 'cost' &&
    (!process.stdin.isTTY || process.env['CI'] || process.env['GITHUB_ACTIONS'])
  ) {
    throw new Error('Lifecycle writes are forbidden in CI and noninteractive sessions.');
  }
  const hours = Number(options.get('--hours') ?? '8');
  const profile = options.get('--profile');
  if (profile && !/^[A-Za-z0-9_.-]+$/.test(profile)) throw new Error('Invalid AWS profile name.');
  mkdirSync(privateDirectory, { recursive: true, mode: 0o700 });
  const lockPath = join(privateDirectory, 'lock');
  const lock = openSync(lockPath, 'wx', 0o600);
  try {
    const store: Store = {
      read: readState,
      write: (state) => writePrivate('inventory.json', state),
    };
    let account = '';
    const execute: Execute = (program, commandArgs) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        CDK_DEFAULT_REGION: region,
        AWS_REGION: region,
        ...(account ? { CDK_DEFAULT_ACCOUNT: account } : {}),
        ...(profile ? { AWS_PROFILE: profile } : {}),
      };
      if (profile) {
        delete env['AWS_ACCESS_KEY_ID'];
        delete env['AWS_SECRET_ACCESS_KEY'];
        delete env['AWS_SESSION_TOKEN'];
        delete env['AWS_SECURITY_TOKEN'];
      }
      const executable = program === 'aws' ? 'aws' : process.execPath;
      const actualArgs =
        program === 'aws'
          ? [
              ...commandArgs,
              '--region',
              region,
              '--output',
              'json',
              '--no-cli-pager',
              ...(profile ? ['--profile', profile] : []),
            ]
          : [
              join(dirname(require.resolve('aws-cdk/package.json')), 'bin', 'cdk'),
              ...commandArgs,
              ...(commandArgs[0] === 'deploy' ? ['--app', assembly] : ['--output', assembly]),
            ];
      const result = spawnSync(executable, actualArgs, {
        cwd: resolve(__dirname, '..'),
        env,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      });
      if (result.error)
        throw new Error(`${program} could not start; verify its installation.`, {
          cause: result.error,
        });
      return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
    };
    const cloud = new SandboxAws(execute, '');
    if (live || action !== 'cost') {
      const identity = record(cloud.call('sts', 'get-caller-identity'));
      account = text(identity['Account']);
      if (!/^\d{12}$/.test(account)) throw new Error('Invalid AWS account identity.');
    }
    let operationId: string | undefined;
    if (action === 'cost' && live) {
      operationId = randomUUID();
      writePrivate('operation.json', { operationId });
    } else if (action === 'up') {
      operationId = text(record(readJson(join(privateDirectory, 'operation.json')))['operationId']);
    }
    const aws = new SandboxAws(execute, account, operationId);
    if (action === 'down') {
      const approvalPath = options.get('--approval');
      if (!approvalPath)
        throw new Error('A separately reviewed private --approval file is required.');
      teardown(aws, store, account, readJson(resolve(root, approvalPath)), () =>
        confirm('destroy'),
      );
      process.stdout.write(
        'Sandbox stack deletion and managed-resource checks completed. Owner-managed/shared/CDK bootstrap resources were not deleted; account-wide zero billing is not guaranteed.\n',
      );
      return;
    }
    let template = offlineTemplate();
    if (live || action === 'up') {
      const result = execute('cdk', [
        'synth',
        stackName,
        '--context',
        'stageName=sandbox',
        '--quiet',
      ]);
      if (result.status !== 0)
        throw new Error(
          'Read-only CDK synthesis failed; verify profile, default VPC, and CDK prerequisites.',
        );
      template = record(readJson(join(assembly, `${stackName}.template.json`)));
    }
    const report = { ...estimate(template, hours), ...(operationId ? { operationId } : {}) };
    const now = Date.now();
    const expiresAt = new Date(now + 3600000).toISOString();
    const example = {
      action: 'up',
      stage: 'sandbox',
      region,
      account: account || 'LIVE_ACCOUNT_REQUIRED',
      scopeSha256: hash(report),
      approvedAt: new Date(now).toISOString(),
      expiresAt,
      approved: false,
      accountVerified: false,
      pricingReviewed: false,
      syntheticOnlyVerified: false,
      ownershipVerified: false,
      acceptUnknownCosts: false,
      maxBaselineUsd: formatUsd(report.baselineMicrousd),
    };
    if (action === 'cost') {
      const current = live ? aws.inventory() : null;
      const state = store.read();
      if (
        current &&
        (!state ||
          current.stackId !== state.stackId ||
          inventoryHash(current) !== inventoryHash(state))
      ) {
        throw new Error('Existing stack cannot be adopted; reconcile its private inventory first.');
      }
      const credit = options.get('--credit-usd');
      const creditExpiry = options.get('--credit-expires');
      if (
        creditExpiry &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(creditExpiry) ||
          !Number.isFinite(Date.parse(creditExpiry)) ||
          new Date(creditExpiry).toISOString().slice(0, 10) !== creditExpiry)
      ) {
        throw new Error('Invalid credit expiry date.');
      }
      const runwayWorkdays = credit
        ? runway(report, credit, Number(options.get('--daily-hours') ?? '8'))
        : undefined;
      const expiryDays = creditExpiry
        ? Math.max(0, Math.floor((Date.parse(creditExpiry) - now) / 86400000))
        : undefined;
      writePrivate('estimate.json', {
        ...report,
        mode: live ? 'live-read-only' : 'offline-not-deployable',
        ...(current
          ? {
              creationTime: current.createdAt,
              accruedBaselineUpperBound: estimate(
                template,
                Math.max(
                  1,
                  Math.min(730, Math.ceil((now - Date.parse(current.createdAt)) / 3600000)),
                ),
              ),
              accruedWarning:
                'Assumed continuously allocated at current size; history gaps, periods beyond 730 hours, and usage-dependent costs are unknown. Not actual billed cost.',
            }
          : {}),
        ...(credit
          ? {
              remainingCreditUsdAssumption: credit,
              baselineOnlyRunwayUpperBoundWorkdays: runwayWorkdays,
              ...(expiryDays !== undefined
                ? {
                    baselineOnlyRunwayUpperBoundCalendarDaysIfUsedEveryDay: Math.min(
                      Number(runwayWorkdays),
                      expiryDays,
                    ),
                  }
                : {}),
              creditExpiryAssumption: creditExpiry ?? 'unknown',
              runwayWarning:
                'Other spend and unknown usage shorten runway. Eligibility is owner-supplied; credit expiry can end runway earlier. Past accrued estimates are not deducted again.',
            }
          : {}),
      });
      writePrivate('approval-up.example.json', example);
      if (current) {
        writePrivate('approval-down.example.json', {
          ...example,
          action: 'down',
          scopeSha256: inventoryHash(current),
        });
      }
      process.stdout.write(
        `Gross baseline: ${report.baselineMicrousd} micro-USD for ${hours} hours; variable costs are additional.\nPrivate estimate and unapproved approval examples: ${privateDirectory}\n`,
      );
      return;
    }
    const approvalPath = options.get('--approval');
    if (!approvalPath)
      throw new Error('A separately reviewed private --approval file is required.');
    const privateApproval = readJson(resolve(root, approvalPath));
    if (action === 'up') {
      provision(aws, store, report, account, privateApproval, () => confirm('provision'));
      const outputs = record(
        aws.call('cloudformation', 'describe-stacks', ['--stack-name', stackName]),
      );
      const stacks = records(outputs['Stacks']);
      const values = records(record(stacks[0])['Outputs']);
      for (const key of ['EcrRepositoryUri', 'StackName', 'Region', 'StageName']) {
        if (
          !values.some(
            (value) => value['OutputKey'] === key && typeof value['OutputValue'] === 'string',
          )
        ) {
          throw new Error(
            'Deployment outputs are incomplete. Stack remains active; inspect privately.',
          );
        }
        for (const name of [
          'Ec2InstanceId',
          'Ec2PublicIp',
          'RdsEndpoint',
          'RdsPort',
          'LedgerTableName',
          'AssetsBucketName',
        ]) {
          if (
            !values.some(
              (value) =>
                value['ExportName'] === `Khatavani${name}-sandbox` &&
                typeof value['OutputValue'] === 'string' &&
                value['OutputValue'],
            )
          ) {
            throw new Error(
              'Required dynamic resource outputs are missing. Stack remains active; inspect privately.',
            );
          }
        }
      }
      writePrivate('outputs.json', values);
      process.stdout.write(
        'Sandbox provisioned. Dynamic deployment outputs are in .sandbox/outputs.json. Keep it running until separately approved teardown.\n',
      );
    }
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      `Sandbox command failed: ${error instanceof Error ? error.message : 'Unknown error'}\n`,
    );
    process.exitCode = 1;
  }
}
