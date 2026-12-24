const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const workflow = fs
  .readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8')
  .replace(/\r\n/g, '\n');
const deployStart = workflow.indexOf('\n  sandbox-deploy:');
const smokeStart = workflow.indexOf('\n  sandbox-post-deploy-smoke:');
const deployJob = workflow.slice(deployStart, smokeStart);
const smokeJob = workflow.slice(smokeStart);

test('sandbox deploy only runs after handoff confirms an eligible merged, ready release', () => {
  assert.ok(deployStart > 0 && smokeStart > deployStart);
  assert.match(deployJob, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop' && needs\.sandbox-discovery\.outputs\.ready == 'true'/);
  assert.match(deployJob, /needs: \[sandbox-discovery, sandbox-handoff\]/);
  assert.match(deployJob, /environment: sandbox-deploy/);
  assert.match(deployJob, /id-token: write/);
});

test('sandbox deploy requires a separately configured role and private document before running', () => {
  assert.match(deployJob, /SANDBOX_DEPLOY_ROLE_ARN: \$\{\{ secrets\.AWS_DEPLOY_ROLE_ARN \}\}/);
  assert.match(deployJob, /SANDBOX_DEPLOY_DOCUMENT_NAME: \$\{\{ vars\.SANDBOX_DEPLOY_DOCUMENT_NAME \}\}/);
  assert.match(deployJob, /if \[ -z "\$SANDBOX_DEPLOY_ROLE_ARN" \] \|\| \[ -z "\$SANDBOX_DEPLOY_DOCUMENT_NAME" \]/);
});

test('sandbox deploy re-verifies the tested artifact before using separate read and deploy roles', () => {
  assert.match(deployJob, /Re-verify tested artifact checksums and identity/);
  assert.match(deployJob, /sha256sum --check sandbox-api-image\.tar\.gz\.sha256 sandbox-runtime-bundle\.tar\.gz\.sha256/);
  const readTokenRequests = (deployJob.match(/Request short-lived GitHub OIDC token \(read\)/g) || []).length;
  const deployTokenRequests = (deployJob.match(/Request short-lived GitHub OIDC token \(deploy\)/g) || []).length;
  assert.equal(readTokenRequests, 1);
  assert.equal(deployTokenRequests, 1);
  assert.match(deployJob, /AWS_ROLE_ARN: \$\{\{ secrets\.AWS_READ_ROLE_ARN \}\}/);
  assert.match(deployJob, /AWS_ROLE_ARN: \$\{\{ secrets\.AWS_DEPLOY_ROLE_ARN \}\}/);
  assert.match(deployJob, /sandbox:preflight -- --output "\$RUNNER_TEMP\/sandbox-resources\.json"/);
});

test('sandbox deploy never runs the private provisioning or teardown commands or migrations', () => {
  assert.doesNotMatch(deployJob, /aws:up|aws:down|migrate deploy|db execute/);
});

test('sandbox deploy publishes the verified image and masks identifying values before use', () => {
  assert.match(deployJob, /sandbox_image_publish\.py" \\/);
  assert.match(deployJob, /--role "\$AWS_DEPLOY_ROLE_ARN" --repository "\$repository"/);
  assert.match(deployJob, /sandbox_json_field\.py" "\$RUNNER_TEMP\/sandbox-resources\.json" repositoryUri/);
  assert.match(deployJob, /sandbox_json_field\.py" "\$RUNNER_TEMP\/sandbox-resources\.json" instanceId/);
  assert.match(deployJob, /echo "::add-mask::\$repository"/);
  assert.match(deployJob, /echo "::add-mask::\$instance_id"/);
  assert.match(deployJob, /echo "::add-mask::\$digest_ref"/);
  assert.match(deployJob, /echo "::add-mask::\$command_id"/);
});

test('sandbox deploy triggers the private trusted runner by SSM and fails closed on timeout or failure', () => {
  assert.match(deployJob, /aws ssm send-command \\/);
  assert.match(deployJob, /--document-name "\$SANDBOX_DEPLOY_DOCUMENT_NAME"/);
  assert.match(deployJob, /Failed\|Cancelled\|TimedOut\|Cancelling\)/);
  assert.match(deployJob, /if \[ "\$status" != Success \]; then/);
});

test('sandbox deploy removes both OIDC tokens and the private discovery output on every outcome', () => {
  const cleanup = deployJob.slice(deployJob.indexOf('Remove deploy credentials and private discovery output'));
  assert.match(deployJob, /name: Remove read OIDC token\s+if: always\(\)/);
  assert.match(cleanup, /if: always\(\)/);
  assert.match(cleanup, /rm -f -- "\$RUNNER_TEMP\/sandbox-deploy-read-oidc-token" "\$RUNNER_TEMP\/sandbox-deploy-write-oidc-token"/);
  assert.match(cleanup, /rm -f -- "\$RUNNER_TEMP\/sandbox-resources\.json" "\$RUNNER_TEMP\/sandbox-published-image\.txt"/);
});

test('sandbox post-deployment smoke test only runs after a successful deploy and needs no AWS credentials', () => {
  assert.match(smokeJob, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/develop' && needs\.sandbox-discovery\.outputs\.ready == 'true'/);
  assert.match(smokeJob, /needs: \[sandbox-discovery, sandbox-deploy\]/);
  assert.match(smokeJob, /run: python scripts\/sandbox_smoke\.py/);
  assert.doesNotMatch(smokeJob, /id-token: write|secrets\.|environment:|aws /);
});
