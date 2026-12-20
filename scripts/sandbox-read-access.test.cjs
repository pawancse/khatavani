const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs.readFileSync(
  path.join(__dirname, '../.github/workflows/sandbox-read-access.yml'),
  'utf8',
).replace(/\r\n/g, '\n');

function step(name) {
  const start = workflow.indexOf(`      - name: ${name}\n`);
  assert.notEqual(start, -1, `Missing step: ${name}`);
  const end = workflow.indexOf('\n      - name:', start + 1);
  return workflow.slice(start, end === -1 ? undefined : end);
}

test('runner context is not used in job-level configuration', () => {
  const steps = workflow.indexOf('    steps:\n');
  assert.notEqual(steps, -1);
  assert.doesNotMatch(workflow.slice(0, steps), /\$\{\{\s*runner\./);
});

test('token creation, authentication, and cleanup share a runner-local path', () => {
  const paths = [
    'Request short-lived GitHub OIDC token',
    'Verify AWS role authentication',
    'Check sandbox prerequisites',
    'Remove temporary OIDC token',
  ].map((name) => {
    const match = step(name).match(/^\s+AWS_WEB_IDENTITY_TOKEN_FILE:\s*(.+)$/m);
    assert.ok(match, `Missing token path in ${name}`);
    return match[1].trim();
  });

  assert.match(paths[0], /^\$\{\{\s*runner\.temp\s*\}\}\//);
  assert.ok(paths.every((tokenPath) => tokenPath === paths[0]));
});

test('prerequisite checks are opt-in and use the protected sandbox environment', () => {
  assert.match(workflow, /environment: sandbox/);
  assert.match(workflow, /check_prerequisites:\n(?:.*\n)*?\s+default: false/);
  assert.match(step('Checkout prerequisite check'), /if: \$\{\{ inputs\.check_prerequisites \}\}/);
  assert.match(step('Check sandbox prerequisites'), /if: \$\{\{ inputs\.check_prerequisites \}\}/);
  assert.match(step('Check sandbox prerequisites'), /AWS_DEFAULT_REGION: us-east-2/);
});
