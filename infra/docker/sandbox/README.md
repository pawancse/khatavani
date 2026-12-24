# Sandbox runtime

This bundle is for the isolated, synthetic Ohio sandbox only. Deployment and
post-deployment checks are now wired into CI as the `sandbox-deploy` and
`sandbox-post-deploy-smoke` jobs described below; certificate issuance and
database setup wiring remain outside this public pipeline (see below).
Do not use the dev/prod deployment script with this bundle.

The API image must be supplied by immutable digest after its build, scan and
runtime checks. On a successful `develop` push, CI preserves the tested image,
its local image ID and an archive checksum as a one-day GitHub Actions artifact.
This artifact is not an ECR push or a deployment; a later protected deployment
must verify and publish that same image. If the artifact expires, rerun the
build, scans and runtime checks rather than rebuilding during deployment.
The same artifact contains a deterministic, allowlisted runtime bundle and
checksum. A separate non-AWS job attests the tested image archive, image ID
and runtime bundle on `develop` pushes. The handoff verifies their GitHub
provenance, source commit, branch and workflow before using them. A checksum
alone detects corruption, not provenance. The instance-side runner, described
below, must independently verify the approved release and artifacts before
execution; handoff verification alone does not constrain content substituted
afterward.
After protected discovery, a read-only handoff job downloads only this CI
run's artifact, verifies its checksums and image identity, and compares the
runtime bundle with the checked-out commit. A confirmed missing sandbox stack
or stopped sandbox instance or database skips the handoff; access failures,
unexpected states and mismatched resources fail the check. It does not publish
or deploy. An unregistered or offline sandbox SSM agent also skips the
handoff; ambiguous identities and unexpected statuses remain errors.
The `sandbox-deploy` and `sandbox-post-deploy-smoke` jobs depend on the same
readiness result, run only after an eligible merged change to `develop`, and
never run the private provisioning or teardown commands.
The owner prepares cost estimates offline. Handoff does not calculate an
estimate or authorize deployment. Verify costs, usage and eligibility, and
obtain the required approvals separately.

## Deployment pipeline (`sandbox-deploy` job)

After `sandbox-handoff` passes and `sandbox-discovery` confirms the sandbox is
ready, `sandbox-deploy` runs in a protected `sandbox-deploy` GitHub
Environment and requires two values the owner configures privately, never in
this repository:

- Secret `AWS_DEPLOY_ROLE_ARN` — a role distinct from the read-only discovery
  role, scoped only to: pushing to the `khatavani-api-sandbox` ECR repository,
  and `ssm:SendCommand` / `ssm:GetCommandInvocation` restricted to the sandbox
  instance and the deployment document named below. It must not have
  migration/database access; the sandbox CD identity does not need it.
- Variable `SANDBOX_DEPLOY_DOCUMENT_NAME` — the name of a privately maintained
  SSM document that performs the actual release on the instance (extracting
  the runtime bundle, applying runtime configuration, and starting the
  updated Compose stack). That document and the trusted, instance-side runner
  it invokes are maintained and verified privately; they are out of scope for
  this public repository and are not implemented here.

The job re-verifies the tested artifact's checksums and image identity
(independent of the earlier handoff job), re-discovers the sandbox target
using the read-only role, publishes the verified image to ECR using
`scripts/sandbox_image_publish.py` under the deploy role, and sends exactly
one SSM command to the verified instance with the published image digest as
its only parameter. It masks the repository URI, instance ID, image digest,
and SSM command ID so they are not written to the public workflow log, and
removes both short-lived OIDC tokens and the private discovery output on
every outcome. It fails closed if the SSM command reports failure,
cancellation, or does not reach `Success` within the timeout; it does not
retry or infer success.
This job never runs database migrations or schema setup — per the current
sandbox scope, migrations are not part of this CD pipeline. It also never
invokes `aws:up` or `aws:down`.

## Post-deployment checks (`sandbox-post-deploy-smoke` job)

After `sandbox-deploy` succeeds, `sandbox-post-deploy-smoke` runs
`scripts/sandbox_smoke.py` from the GitHub-hosted runner with no AWS
credentials, checking the viewer and direct-origin HTTPS endpoints described
below. This closes the previously open item connecting the smoke script to
the workflow. Neither job has been executed against live infrastructure: the
deploy role, SSM document, and protected environment must be configured by
the owner before the first real run.

The sandbox image publisher validates the artifact, commit label, assumed
sandbox role and returned ECR digest. Before loading or pushing an image, it
requires `iam:GetRole` for the expected role and checks its full ARN and unique
role ID against the active STS session. This identifies the role but does not
verify its effective permissions, trust policy, or indirect instance access.
It is invoked by the `sandbox-deploy` job described above under the separately
configured deploy role; do not invoke it without verified resource ownership
and the protected deployment approval.
Parameter Store must supply the
database and administrator credentials privately. The Keycloak JDBC URL must
target a separate `keycloak` schema in the sandbox database. The database
preparation component is designed to create that schema using the configured
Keycloak DB user, reject an existing schema owned by another user, and apply
committed Prisma migrations with a separate migration-only database login using
the immutable API image. After each successful migration, it grants the API
login access to migration-owned public application tables and sequences, but
not the Prisma migration history table. It rejects public relations owned by
another role. Container-level validation has not run locally. If the schema has not already been created,
the Keycloak DB user needs permission to create it; credentials and privileges
must be configured privately. The component is not connected to a deployment
runner. It requires independently verified synthetic resources, a trusted RDS
CA file readable by the API image user, and an assessment of pending migrations
for data-loss risk before execution. Neither database setup nor migrations are
performed by Compose. A timeout does not prove that the database command has
stopped; investigate its state before retrying. Do not automatically reverse
migrations.
An initial-role bootstrap component can instead create separate API,
Keycloak and migration login roles and a Keycloak-owned schema in one transaction on a
fresh database. It refuses existing target roles, a Keycloak schema or public
relations and does not reset existing passwords. Role passwords must be
32-128 URL-safe alphanumeric, underscore or hyphen characters, generated
privately with a cryptographically secure random generator. Its administrator connection
must use a separately verified sandbox database and a distinct privileged
user. The migration login has database and public-schema CREATE privileges;
the API login does not. Keep the migration credential out of application
containers and runtime configuration, and deliver it only to the migration
step through a separately protected private channel. Secure provisioning and
rotation for this additional credential are not yet implemented. The component
is not connected to a runner; independently verify the
target, exclusively synthetic scope, credentials, permissions and migration
safety before any approved execution. A failure or timeout must be reconciled
before retrying. A migration failure may leave partial changes; a grant
failure after a successful migration also blocks deployment until reconciled.
It must not be used to adopt or modify existing databases.
All database connections require verified TLS and an explicitly supplied,
trusted RDS CA bundle mounted read-only into the API and Keycloak containers.
The configuration validator accepts only SecureString parameters named
`DATABASE_URL`, `KEYCLOAK_DB_URL`, `KEYCLOAK_DB_USERNAME`,
`KEYCLOAK_DB_PASSWORD`, `KEYCLOAK_ADMIN`, `KEYCLOAK_ADMIN_PASSWORD`,
`GRAFANA_ADMIN_USER`, and `GRAFANA_ADMIN_PASSWORD` under
`/khatavani/sandbox/runtime/`. It checks both URLs against a separately
verified sandbox RDS endpoint, rejects unexpected connection options and
requires the API's public schema, Keycloak's separate schema and distinct
database usernames. This username check does not establish database privileges.
Prisma uses
`sslmode=require`, `sslaccept=strict`, and
`sslrootcert=/run/khatavani-rds/ca.pem`; Keycloak JDBC uses
`sslmode=verify-full` and the same root certificate path. The file generator
must run on Linux with a private temporary directory and never print its input.
Its `--from-ssm` option reads exactly those eight
parameters with decryption using the current AWS identity and Ohio region;
it does not configure permissions or verify the identity. A future deployment
runner must verify the instance and its role, supply the independently
discovered database endpoint and port, prevent inherited environment values
from overriding the generated Compose env file, and remove that file after use.
Do not invoke this option until the target and authorization are verified.

Nginx publishes only ports 80 and 443, exposes API and auth routes, and rejects
Grafana and Keycloak administration routes. Grafana has no public port and
uses an isolated network. Access to Grafana or Keycloak administration needs a
separately controlled operator path. The certificate directory must contain a
valid trusted certificate and key under the selected Certbot lineage; the
certificate must match the origin hostname. ACME issuance needs a bootstrap
mechanism before this HTTPS configuration can start. Do not substitute a
self-signed certificate for deployment.

The bundle includes a separate HTTP-only Nginx bootstrap configuration that
serves ACME challenges for `origin.sandbox.khatavani.in` and rejects other
requests. It does not issue certificates. A future runner must verify DNS
ownership and the sandbox instance, ensure port 80 is available without
stopping existing services, manage the ACME account and certificate files
privately, and validate the resulting trusted certificate before use.

The bundled `sandbox_origin_dns.py` can check that the host resolver returns
only the independently verified sandbox instance's public IPv4 address for
the origin hostname. Supply that address privately as `{"publicIp":"..."}` on
standard input; do not log it. This is not authoritative DNS verification and
does not prove public ACME reachability, resource ownership or approval. The
future runner must independently verify those prerequisites before issuance.

The bundled `sandbox_certificate.py` checks that an origin certificate chains
to the host's default trust store, matches the origin hostname and its private
key, and has at least seven days remaining. It invokes OpenSSL without logging
certificate or key content. It does not obtain, renew, install, or reload a
certificate or validate the trust store. Protect the certificate directory and the host's trust store from
untrusted modification; the deployment runner must call it after verifying the
target and before using the certificate.

The bundle includes a renewal command and systemd service/timer; neither is
installed or enabled by the bundle. After separately approved deployment, the
runner must install trusted Certbot, configure its webroot lineage for
`origin.sandbox.khatavani.in`, and place both Python scripts and the unit files
in root-owned, non-writable locations matching the service. Compose must use
project name `khatavani-sandbox`, `SANDBOX_TLS_DIR=/etc/letsencrypt`, and
`SANDBOX_ACME_DIR=/var/lib/khatavani/acme`. Only the origin lineage's live and
archive directories are mounted read-only: the live certificate links into
its archive. Protect the host directory, renewal configuration, account and
logs; do not mount other certificates or ACME account keys into Nginx.
Before enabling the timer, verify that the lineage uses the intended ACME
account, webroot, hostname and controlled hooks, run a staging renewal and
verify certificate serving and failure alerts. The command checks the local
Docker socket and refuses an unexpected or ambiguous Nginx container, mounts,
or a certificate lineage containing other names. It invokes Certbot with a
controlled environment, checks the certificate, tests and reloads Nginx, and
verifies that local Nginx serves the checked certificate over trusted TLS. A failure or
timeout requires private investigation; the script does not roll back
Certbot's live files or prove that CloudFront accepted the renewed certificate.
Certificate expiry monitoring and initial issuance are not yet wired.

The memory limits are initial safeguards, not measured capacity. Health,
resource usage, TLS, authentication, and the unchanged GitHub Pages route must
be verified after deployment. PowerSync is deferred and is not included.

`python scripts/sandbox_smoke.py` provides a read-only viewer-side check after
an approved deployment, plus a direct origin check using the origin hostname
for TLS and the API hostname as the forwarded HTTP Host. It verifies API health
and OpenAPI, Keycloak discovery and issuer, unauthenticated API rejection,
blocked administration routes on both viewer and direct origin, and the existing
Pages route over HTTPS. It does not deploy or verify database contents,
authenticated login, CloudFront's actual origin connection, origin identity,
resource capacity, or backup and restore. The direct check requires network
access to the origin and uses the host's default TLS trust store. The check
refuses OpenSSL trust/configuration environment overrides; the host and its
trust store must still be protected from untrusted modification.
It runs automatically as the `sandbox-post-deploy-smoke` job after a
successful `sandbox-deploy`.
