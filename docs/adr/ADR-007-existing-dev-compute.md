# ADR-007: Reuse the Existing Dev EC2 Instance

**Status:** Proposed

## Context

ADR-004's existing CDK stack creates its own EC2 instance and targets Mumbai by
default. The selected short-lived dev test instead reuses the existing EC2
instance in Ohio and provisions a separate RDS instance. This exception is
for dev only; it does not change the production architecture.

## Decision

The separate `DevExistingComputeStack` provisions a private, encrypted,
single-AZ dev RDS instance, a dedicated EC2 database-access security group, and
an instance profile for the existing deployment script. It does not create,
modify, or attach resources to an EC2 instance. Attachment of the security
group and profile requires separate approval and an explicit operation.

The RDS instance is retained on stack deletion or replacement. Retained
resources continue to incur charges and must not be deleted without approval.
The RDS password must already exist as a standard SSM SecureString at
`/khatavani/dev/rds/password`; runtime parameters are separate.

The existing full dev stack and this stack use the same dev RDS identifier and
CloudFormation exports. They cannot be deployed together unchanged.

## Validation and deployment gates

- The CDK tests synthesize the stack without AWS writes. The CDK entry point
  requires `CDK_DEFAULT_ACCOUNT`, `CDK_DEFAULT_REGION=us-east-2`, and
  `DEV_VPC_ID`, and can be selected with
  `cdk --app "npx ts-node --prefer-ts-exts bin/dev-existing-compute.ts"`.
- Before deployment, run a CDK diff in CI, obtain approval for the exact AWS
  writes and costs, and resolve security findings and deployment prerequisites.
  Running a local diff does not substitute for the required CI diff.
- Verify the existing host's VPC, security groups, profile, software, SSH or
  SSM access, available memory, runtime parameters, domain, and certificates.
  Adding a group must preserve existing groups; do not replace an existing
  instance profile without assessing its permissions and dependencies.
- Deploying a stage replaces the shared Compose runtime and applies migrations.
  Assess availability and data-loss risks before switching. Verify the API
  health endpoint after deployment.
- Stopping EC2 and RDS is a separate approved operation. RDS restarts
  automatically after seven days; storage, backups, logs, and other resources
  can continue to incur charges while instances are stopped.
