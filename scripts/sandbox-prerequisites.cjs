const { spawnSync } = require('node:child_process');

const checks = [
  {
    name: 'Default VPC',
    args: [
      'ec2', 'describe-vpcs',
      '--filters', 'Name=is-default,Values=true',
      '--query', 'length(Vpcs)',
    ],
  },
  {
    name: 'EC2 t3.small regional offering',
    args: [
      'ec2', 'describe-instance-type-offerings',
      '--location-type', 'region',
      '--filters', 'Name=instance-type,Values=t3.small',
      '--query', 'length(InstanceTypeOfferings)',
    ],
  },
  {
    name: 'RDS PostgreSQL 16 db.t3.micro regional offering',
    args: [
      'rds', 'describe-orderable-db-instance-options',
      '--engine', 'postgres',
      '--db-instance-class', 'db.t3.micro',
      '--query', "length(OrderableDBInstanceOptions[?starts_with(EngineVersion, '16.')])",
    ],
  },
];

function runChecks(runAws, report) {
  let success = true;
  for (const check of checks) {
    const result = runAws([
      ...check.args, '--region', 'us-east-2', '--output', 'json', '--no-cli-pager',
    ]);
    if (result.status !== 0 || result.error) {
      const code = (result.stderr ?? '').match(/An error occurred \(([A-Za-z0-9._-]+)\)/)?.[1];
      report(`FAIL: ${check.name}: AWS CLI failed${code ? ` (${code})` : ''}; details suppressed.`);
      success = false;
      continue;
    }

    const count = (result.stdout ?? '').trim();
    if (!/^\d+$/.test(count)) {
      report(`FAIL: ${check.name}: unexpected AWS response; details suppressed.`);
      success = false;
    } else if (Number(count) === 0) {
      report(`FAIL: ${check.name}: not found in us-east-2.`);
      success = false;
    } else {
      report(`PASS: ${check.name}: found in us-east-2.`);
    }
  }
  report('Regional offerings do not guarantee quota or capacity. Billing, credits and resource ownership were not checked.');
  return success;
}

if (require.main === module) {
  const success = runChecks(
    (args) => spawnSync('aws', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
    (message) => process.stdout.write(`${message}\n`),
  );
  if (!success) process.exitCode = 1;
}

module.exports = { runChecks };
