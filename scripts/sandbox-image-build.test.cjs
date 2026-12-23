const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs
  .readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8')
  .replace(/\r\n/g, '\n');
const start = workflow.indexOf('  sandbox-image:\n');
const end = workflow.indexOf('\n  # ─── Build ', start);

test('sandbox image preparation runs after checks without AWS access or publishing', () => {
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const job = workflow.slice(start, end);

  assert.match(job, /needs: \[test, security-scan, aws-infrastructure\]/);
  assert.match(
    job,
    /github\.event_name == 'pull_request' \|\| github\.ref == 'refs\/heads\/develop'/,
  );
  assert.match(job, /permissions:\n\s+contents: read/);
  assert.match(job, /org\.opencontainers\.image\.revision=\$\{\{ github\.sha \}\}/);
  assert.match(job, /image-ref: khatavani-api:\$\{\{ github\.sha \}\}/);
  assert.match(job, /severity: CRITICAL,HIGH/);
  assert.match(job, /exit-code: '1'/);
  assert.doesNotMatch(
    job,
    /id-token: write|configure-aws-credentials|docker push|aws ecr|secrets\./,
  );
});

test('legacy shared-host workflow cannot push or deploy', () => {
  const legacy = fs
    .readFileSync(path.join(__dirname, '../.github/workflows/docker-build.yml'), 'utf8')
    .replace(/\r\n/g, '\n');

  assert.match(legacy, /on:\n\s+workflow_dispatch:/);
  assert.doesNotMatch(legacy, /^\s{2}(push|pull_request|schedule|workflow_call):/m);
  assert.match(legacy, /permissions: \{\}/);
  assert.match(legacy, /exit 1/);
  assert.doesNotMatch(legacy, /uses:|secrets\.|id-token: write|docker push|aws |scp|ssh/i);
});
