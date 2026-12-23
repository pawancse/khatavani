# Standalone sandbox operations

**Do not run older copies of `aws:up` or `aws:down`.** The requested backup
and restore workflow is not complete, and those copies do not enforce it.
Lifecycle updates are managed separately from this public CD work.

From the repository root:

```powershell
npm run aws:cost -- --stage sandbox --hours 176
npm run aws:cost -- --stage sandbox --hours 8 --live --profile sandbox-owner
npm run aws:up -- --stage sandbox --hours 8 --profile sandbox-owner --approval .sandbox\up-approval.json
npm run aws:cost -- --stage sandbox --hours 8 --live --profile sandbox-owner
npm run aws:down -- --stage sandbox --profile sandbox-owner --approval .sandbox\down-approval.json
```

These are explicit operator commands, not deployment steps. No workflow invokes
them. They support only `sandbox` in `us-east-2`. The separate owner-managed
instance, default VPC, shared resources, DNS, GitHub Pages, and CDK bootstrap
resources are never adopted or torn down by these scripts. Dev/prod CDK behavior
is unchanged; these commands cannot target those environments.

## Prerequisites

- Node/npm dependencies installed at the root and in `infra/aws`; AWS CLI v2.
- A separately configured owner profile with the permissions required for CDK
  provisioning and scoped teardown. Prefer short-lived credentials. Do not put
  credentials in approval files or commit them. These scripts do not read the
  root `.env`, change credentials, create IAM users, or configure AWS accounts.
- A usable default VPC in Ohio and a previously approved CDK bootstrap setup.
  The scripts never run `cdk bootstrap`; any prerequisite infrastructure needs
  its own inspection and approval.
- The sandbox RDS password exists as an SSM SecureString at
  `/khatavani/sandbox/rds/password`, configured privately by the owner. Its value
  is never put in the template or cost report. This pre-existing parameter is
  outside teardown scope.
- Private verification of account usage, eligibility, pricing, ownership, and
  synthetic-only data, plus approval for the exact intended scope.

The deployment identity should not have provisioning/deletion permissions.
Named profiles switch credentials, but are not an isolation boundary from an
agent or another process on this computer. `--profile` is passed explicitly to
AWS CLI and CDK; inherited access-key/session-token environment variables are
removed from those child processes when selecting a named profile.

## Read-only deployment discovery

After the build and image checks succeed on a `develop` push, the protected
`sandbox` environment runs infrastructure discovery using its configured
`AWS_READ_ROLE_ARN` and short-lived OIDC credentials. The role needs read access
to STS, CloudFormation, EC2, Systems Manager instance information, RDS, ECR and
DynamoDB. A missing stack, unexpected identity or status, or denied read fails
the job; it does not provision, deploy, or tear down anything.

Discovery checks stack outputs against resource metadata, the EC2 and SSM
status and current public IP, a private available RDS instance, the ECR
repository, and the ledger table. It only checks the S3 bucket through
CloudFormation metadata. Passing
does not establish resource ownership, synthetic-only data, runtime readiness,
DNS/TLS, or authorization to deploy. These require separate verification and
approval. The `--hours` cost estimate never stops the sandbox; the owner
chooses when to run the separately approved `aws:down` command.

For a future deployment handoff, run
`npm run sandbox:preflight -- --output PRIVATE_FILE` from `infra/aws` to write
verified identifiers to a new file instead of the log. It refuses to overwrite
an existing file. Store it only in a private temporary directory and remove it
after use. Windows requires appropriate directory ACLs; the Unix file mode
alone does not ensure privacy. This option does not deploy.

## Private estimates and approvals

The ignored `.sandbox` directory contains local estimates, approval examples,
resource inventory, and deployment outputs. Do not publish or commit these
files. On Windows, protect this directory with appropriate filesystem ACLs;
Unix permission modes alone do not establish privacy.

`aws:cost` defaults to offline synthesis with synthetic VPC/account metadata.
This needs no AWS credentials and cannot be used to approve a live deployment.
`--live` performs read-only identity, CDK lookup/synthesis, and stack discovery.
It does not create resources or enable billing features. It generates a unique
provisioning-operation token and an actual account-specific template.

The gross estimate covers approved compute, allocated disk, and one public
IPv4 using a dated Ohio pricing snapshot. It identifies usage-dependent costs
as unknown/additional, not zero. It is not an invoice, a complete quote, a
spending cap, or a Free Tier entitlement check. Review current pricing privately
before every approval; update the pricing snapshot if rates change. Creation,
setup, and deletion time also count toward the planned billable hours.
Custom-resource effects and charges are also explicitly unknown. Changes to
the report change its approval scope; generate and review a fresh report and
approval rather than reusing earlier approval evidence.

Optional assumed credit runway:

```powershell
npm run aws:cost -- --stage sandbox --hours 176 --credit-usd 100 --daily-hours 8 --credit-expires 2027-01-31
```

The supplied balance is a **current remaining balance**: accrued estimates are
not subtracted again. Baseline-only runway is an upper bound; variable usage,
other account spend, credit eligibility, and expiry can shorten it. The
calendar bound assumes use every day. An existing stack's accrued report
assumes continuous allocation at its current size and explicitly labels gaps
and the 730-hour reporting limit. It does not reconstruct historic billing.

### Provision

1. Run `aws:cost --live` with the intended `--hours`.
2. Privately review the estimate, template, ownership, and synthetic-only scope.
3. Copy `.sandbox/approval-up.example.json` to `.sandbox/up-approval.json`.
   Fill in true attestations **only after verification and actual approval**.
   `scopeSha256` must match the report; `maxBaselineUsd` must cover the
   baseline as a quoted decimal USD string with at most six decimal places.
   `acceptUnknownCosts` acknowledges additional variable charges,
   not a maximum account spend. The report binds the unique operation token.
4. Use valid `approvedAt`/`expiresAt` UTC timestamps: approval expires within
   24 hours and must not be future-dated.
5. Run `aws:up` with the same hours/profile and type `PROVISION SANDBOX` in an
   interactive terminal. A changed template, report, account, or operation
   requires renewed private review. CDK's additional security prompt is disabled
   only after the script's scope-bound approval and operator confirmation.

Approval rejections list failed field names without exposing their values.
For a `scopeSha256` mismatch, check the hours, template, and operation token;
do not overwrite the hash to bypass review. For an `account` mismatch, verify
the selected profile privately. Verification flags must be JSON booleans.

For example, `"maxBaselineUsd": "0.382620"` allows a $0.382620 baseline.
Reports retain integer micro-USD internally for exact calculations. Previously
prepared approvals using integer-string `maxBaselineMicrousd` remain supported;
to migrate, replace that field with `maxBaselineUsd` containing its value divided
by 1,000,000. Do not include both fields. This equivalent unit conversion alone
does not change the report hash or require regenerating the provisioning token.
Do not round the allowance below the baseline. JSON numbers, negative amounts,
scientific notation, and more than six decimal places are rejected.

The script refuses existing stacks and unresolved inventories. It creates a
new `t3.small` sandbox with an encrypted 8 GiB gp3 root, PostgreSQL
`db.t3.micro`/20 GiB gp2, DynamoDB, versioned S3, CloudWatch/SNS, and its own ECR
repository. CPU credits use standard mode on EC2; workload capacity remains
unverified. Sandbox S3 tier transitions and ledger TTL are disabled.

CDK first prepares a uniquely named change set without executing it. Only a
new stack in `REVIEW_IN_PROGRESS`, with this operation on its change set and
additions only, may be executed. A prepared update or mismatched operation is
refused, including a stack that appeared after the initial existence check.
Before execution, the operation and all required lifecycle tags are checked on
the change set: AWS does not apply them to the draft stack yet. CDK explicitly
receives every required tag. The draft must have a recent creation time and no
resources.
Each tag uses its own `--tags KEY=VALUE` argument; the installed CLI accepts
one value per occurrence. Failure reporting preserves the original deployment
error even if inspection of a remaining draft also fails.

An existing `REVIEW_IN_PROGRESS` draft is never adopted or automatically
executed. If a previous attempt left one, inspect its change-set provenance and
actual resource inventory privately. Separately confirm cleanup only for a
verified script-owned, unexecuted, empty draft; preserve `CDKToolkit` and all
shared resources. After owner-operated deletion completes, run `aws:cost --live`
again and review a fresh approval before retrying startup. Stop if ownership,
execution status, or resource/data classification is uncertain.

Dynamic outputs are written to `.sandbox/outputs.json`; deployment tooling must
consume current outputs separately rather than invoking these lifecycle
commands. Fresh databases still require the repeatable migration/synthetic
configuration steps in the application deployment ticket.

### Interrupted startup

An expired MFA session does not stop CloudFormation creation. Refresh the
operator profile and inspect the stack read-only; do not rerun `aws:up`, delete
an active stack as an empty draft, or regenerate the original report/token while
recovery is unresolved. Preserve the original template, estimate, approval, and
operation record.

Missing inventory/outputs require verified original account, operation, scoped
stack identity, completed creation, and template provenance before private
control files can be restored. A template mismatch still stops recovery.
Cosmetic differences are not automatically accepted: any one-time reconciliation
requires separate owner approval of the exact differences and evidence that
resource settings and executable startup commands are unchanged. Record the
original approved and actual deployed hashes separately, retain private
reconciliation evidence, and never overwrite existing control files.

Emitted descriptions and startup comments use ASCII to avoid observed
non-ASCII replacement changing deployed fingerprints. Hash checks remain exact;
there is no lossy normalization or automatic adoption. Recovery is not a new
deployment and does not authorize teardown. Running resources continue billing;
`--hours` is an estimate input, not automatic shutdown.

### Teardown

1. Keep the inventory from provisioning. It records the created stack ARN,
   operation token, deployed template hash, resource IDs, and attached volumes.
   Tags or environment names alone are not sufficient ownership evidence.
2. Run `aws:cost --live` again to prepare `approval-down.example.json`.
3. Privately inspect the actual resource inventory and data. Copy the example
   to `down-approval.json`, then record a **separate** current approval only if
   ownership, isolation, and exclusively synthetic data are verified.
4. Run `aws:down` and type `DESTROY SANDBOX`. CI and noninteractive invocation
   are rejected. A changed inventory/template/volume set requires reconciliation
   and renewed approval before destruction.

Teardown deletes the CloudFormation stack, terminating its EC2 instance and
deleting its root volume and disposable managed storage. S3 versions and ECR
images are emptied through their CDK deletion providers. Automated RDS backups
are deleted without a final snapshot. RDS/application log groups are managed
by the stack; provider-function logs are separately removed only when tied to
the approved stack function and created during that sandbox's lifetime.

Deletion is awaited and residual checks cover stack retention, instances,
volumes/snapshots, RDS backups/snapshots, DynamoDB backups, buckets, images, and
logs. Independently attached public IP allocations are rejected before
teardown. Unknown ownership, missing permissions, deletion failures, or
residual resources produce a nonzero result, not false success.

Automated RDS backups are queried with the `db-instance-id` filter so retained
backups remain detectable after the database is deleted. The direct
`DBInstanceIdentifier` parameter requires an existing database and can fail
after successful deletion. Filtered query failures still stop verification.

Keep the inventory and investigate failures privately. A newly created partial
stack may be recorded after a provisioning failure; changed or unverified
partial state requires owner reconciliation rather than automatic adoption.
If checks fail after stack deletion, inspect the recorded stack ARN and finish
all residual checks before recording deleted state or restarting provisioning;
`DELETE_COMPLETE` alone does not prove managed-resource cleanup.
Do not delete arbitrary resources to clear a failed check. The script does
not guarantee zero account-wide billing, erase already incurred charges, or
remove shared/bootstrap/owner-managed resources.

## Local validation

```powershell
npm --prefix infra\aws run build
npm --prefix infra\aws test -- --runInBand
```

Tests use synthetic templates and mocked AWS responses. Real provisioning,
teardown, and application smoke tests need separate approved operator runs;
local test success is not evidence that AWS deployment succeeded.
