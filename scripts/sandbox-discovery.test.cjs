const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8');
const job = workflow.slice(workflow.indexOf('\n  sandbox-discovery:'));

test('sandbox discovery is protected and follows the build and image checks', () => {
  assert.match(job, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop'/);
  assert.match(job, /needs: \[build, sandbox-image\]/);
  assert.match(job, /environment: sandbox/);
  assert.match(job, /id-token: write/);
  assert.match(job, /secrets\.AWS_READ_ROLE_ARN/);
  assert.doesNotMatch(
    job,
    /aws:(?:up|down)|aws\s+(?:cloudformation\s+deploy|ssm\s+send-command|ecr\s+put)/,
  );
});

test('OIDC token uses a single temporary path and is always removed', () => {
  const paths = [...job.matchAll(/AWS_WEB_IDENTITY_TOKEN_FILE:\s*(.+)/g)].map((match) =>
    match[1].trim(),
  );
  assert.equal(paths.length, 3);
  assert.ok(paths.every((tokenPath) => tokenPath === paths[0]));
  assert.match(job, /name: Remove temporary OIDC token\s+if: always\(\)/);
  assert.match(job, /unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN/);
});
