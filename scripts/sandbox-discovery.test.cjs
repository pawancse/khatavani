const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8');
const discoveryStart = workflow.indexOf('\n  sandbox-discovery:');
const handoffStart = workflow.indexOf('\n  sandbox-handoff:');
const job = workflow.slice(discoveryStart, handoffStart);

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

test('handoff validates this run\'s artifact after protected discovery without deploying', () => {
  assert.ok(discoveryStart >= 0 && handoffStart > discoveryStart);
  const handoff = workflow.slice(handoffStart);
  assert.match(handoff, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop'/);
  assert.match(handoff, /needs: \[sandbox-discovery, sandbox-image\]/);
  assert.match(handoff, /name: sandbox-api-image-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(handoff, /sha256sum --check sandbox-api-image\.tar\.gz\.sha256 sandbox-runtime-bundle\.tar\.gz\.sha256/);
  assert.match(handoff, /docker image inspect --format '\{\{\.Id\}\}'/);
  assert.match(handoff, /org\.opencontainers\.image\.revision/);
  assert.match(handoff, /cmp sandbox-runtime-bundle\.tar\.gz/);
  assert.match(handoff, /sandbox_bundle\.py" extract/);
  assert.doesNotMatch(handoff, /id-token: write|secrets\.|aws:up|aws:down|docker (?:image )?push|aws\s/);
});
