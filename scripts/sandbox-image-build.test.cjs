const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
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

test('legacy deploy entry point fails closed for every stage', () => {
  for (const stage of ['sandbox', 'dev', 'prod', 'other']) {
    const result = spawnSync('bash', [path.join(__dirname, 'deploy.sh')], {
      encoding: 'utf8',
      env: { ...process.env, STAGE_NAME: stage },
    });
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not wired|placeholder|must be sandbox/);
  }
});

test('only a tested develop image is preserved for a later deployment', () => {
  const job = workflow.slice(start, end);
  const scan = job.indexOf('name: Scan sandbox deployment image');
  const runtime = job.indexOf('name: Verify API image runtime and migrations');
  const packageImage = job.indexOf('name: Package the tested sandbox image');
  const upload = job.indexOf('name: Preserve tested sandbox image for deployment');
  assert.ok(scan >= 0 && scan < runtime && runtime < packageImage && packageImage < upload);
  const artifactSteps = job.slice(packageImage);
  assert.equal(
    (artifactSteps.match(/if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop'/g) || []).length,
    2,
  );
  assert.match(artifactSteps, /docker image inspect --format/);
  assert.match(artifactSteps, /docker image save "khatavani-api:\$\{\{ github\.sha \}\}"/);
  assert.match(artifactSteps, /sha256sum sandbox-api-image\.tar\.gz/);
  assert.match(artifactSteps, /python scripts\/sandbox_bundle\.py pack/);
  assert.match(artifactSteps, /sha256sum sandbox-runtime-bundle\.tar\.gz/);
  assert.match(artifactSteps, /if-no-files-found: error/);
  assert.match(artifactSteps, /retention-days: 1/);
});

test('only tested develop artifacts receive provenance in a separate non-AWS job', () => {
  const attestStart = workflow.indexOf('\n  sandbox-attest:');
  const attestEnd = workflow.indexOf('\n  sandbox-discovery:', attestStart);
  assert.ok(attestStart > end && attestEnd > attestStart);
  const job = workflow.slice(attestStart, attestEnd);
  assert.match(job, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop'/);
  assert.match(job, /needs: sandbox-image/);
  assert.match(job, /id-token: write/);
  assert.match(job, /attestations: write/);
  assert.match(job, /name: sandbox-api-image-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(job, /actions\/attest-build-provenance@e8998f949152b193b063cb0ec769d69d929409be/);
  for (const artifact of ['sandbox-api-image.tar.gz', 'sandbox-api-image.id', 'sandbox-runtime-bundle.tar.gz']) {
    assert.ok(job.includes(artifact));
  }
  assert.doesNotMatch(job, /environment: sandbox|secrets\.|configure-aws-credentials|aws\s/);
});
