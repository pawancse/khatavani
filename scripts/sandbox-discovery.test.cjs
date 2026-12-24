const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8');
const discoveryStart = workflow.indexOf('\n  sandbox-discovery:');
const handoffStart = workflow.indexOf('\n  sandbox-handoff:');
const job = workflow.slice(discoveryStart, handoffStart);

test('sandbox discovery is protected and checks readiness before the handoff', () => {
  assert.match(job, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop'/);
  assert.doesNotMatch(job, /^\s+needs:/m);
  assert.match(job, /environment: sandbox/);
  assert.match(job, /id-token: write/);
  assert.match(job, /secrets\.AWS_READ_ROLE_ARN/);
  assert.match(job, /sandbox:preflight -- --status/);
  assert.match(job, /ready\) echo "ready=true"/);
  assert.match(job, /not-running\)[\s\S]*echo "ready=false"/);
  assert.match(job, /\*\) echo "::error::Unexpected sandbox preflight status\."; exit 1/);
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
  assert.match(handoff, /needs: \[build, sandbox-discovery, sandbox-image, sandbox-attest\]/);
  assert.match(handoff, /needs\.sandbox-discovery\.outputs\.ready == 'true'/);
  assert.match(handoff, /npm --prefix "infra\/aws" run sandbox:deployment-estimate/);
  assert.match(handoff, /SANDBOX_MONTHLY_USAGE_USD: \$\{\{ vars\.SANDBOX_MONTHLY_USAGE_USD \}\}/);
  assert.match(handoff, /--monthly-usage-usd "\$SANDBOX_MONTHLY_USAGE_USD"/);
  assert.ok(handoff.indexOf('sandbox:deployment-estimate') < handoff.indexOf('Download this run'));
  assert.match(handoff, /name: sandbox-api-image-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(handoff, /gh attestation verify "\$artifact" --repo pawancse\/khatavani/);
  assert.match(handoff, /--signer-workflow pawancse\/khatavani\/\.github\/workflows\/ci\.yml/);
  assert.match(handoff, /--source-ref refs\/heads\/develop --source-digest "\$GITHUB_SHA"/);
  assert.match(handoff, /--deny-self-hosted-runners/);
  assert.ok(handoff.indexOf('Verify tested artifact provenance') < handoff.indexOf('Validate tested image and runtime bundle'));
  assert.match(handoff, /sha256sum --check sandbox-api-image\.tar\.gz\.sha256 sandbox-runtime-bundle\.tar\.gz\.sha256/);
  assert.match(handoff, /docker image inspect --format '\{\{\.Id\}\}'/);
  assert.match(handoff, /org\.opencontainers\.image\.revision/);
  assert.match(handoff, /cmp sandbox-runtime-bundle\.tar\.gz/);
  assert.match(handoff, /sandbox_bundle\.py" extract/);
  assert.doesNotMatch(handoff, /id-token: write|secrets\.|aws:up|aws:down|docker (?:image )?push|aws\s/);
});
