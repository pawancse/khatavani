# Contributing to Khatavani

Khatavani is an AI-orchestrated project. Kiro is the master agent — it creates tickets, delegates to sub-agents, runs the Reviewer Agent, and manages deployments. The developer (Pawan) is involved for architecture decisions, cost decisions, and CA/legal sign-offs.

---

## Development Workflow

### 1. Every change starts with a GitHub Issue

Before writing any code:

1. Find the relevant issue in the [GitHub Project board](https://github.com/khatavani-app/khatavani/projects)
2. Assign it to yourself (or confirm Kiro has assigned it)
3. Move it to **In Progress**
4. Create a branch from `develop`

### 2. Branch naming

```
feature/KHAT-{issue-number}-short-description
fix/KHAT-{issue-number}-short-description
chore/KHAT-{issue-number}-short-description
docs/KHAT-{issue-number}-short-description
spike/KHAT-{issue-number}-short-description
```

Examples:

```
feature/KHAT-042-billing-gst-engine
fix/KHAT-067-paise-rounding-loose-items
docs/KHAT-012-adr-offline-sync
```

### 3. Commit message format (Conventional Commits)

```
<type>(<scope>): <description> [KHAT-<number>]
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `security`, `perf`

Scopes: `api`, `mobile`, `desktop`, `infra`, `adr`, `ci`, `auth`, `billing`, `inventory`, `khata`, `gst`

Examples:

```
feat(api): add GST calculation endpoint [KHAT-42]
fix(mobile): correct paise rounding on loose items [KHAT-67]
test(api): add unit tests for billing service [KHAT-42]
docs(adr): add ADR-003 financial precision decision [KHAT-12]
chore(infra): update Docker Compose resource limits [KHAT-55]
security(api): add rate limiting to public endpoints [KHAT-88]
```

### 4. Open a Pull Request

- Target branch: `develop` (never `main` directly)
- Use the PR template (auto-populated)
- Reference the issue: `Closes #42`
- Paste Reviewer Agent findings and how they were addressed

### 5. CI must pass before merge

All of these must be green:

- ESLint (no errors)
- TypeScript type check (no errors)
- Unit tests (coverage ≥ 80%)
- npm audit (no high severity)
- Build (all packages compile)

---

## Branch Strategy

| Branch           | Purpose                                      | Protection                             |
| ---------------- | -------------------------------------------- | -------------------------------------- |
| `main`           | Production-ready. Tagged releases only.      | PR required + CI pass + no direct push |
| `develop`        | Integration branch. All features merge here. | PR required + CI pass                  |
| `feature/KHAT-*` | Feature development                          | None                                   |
| `fix/KHAT-*`     | Bug fixes                                    | None                                   |
| `release/vX.Y.Z` | Release candidate preparation                | PR required                            |

---

## Non-Negotiable Code Rules

> Violations block merges. Reviewer Agent enforces these automatically.

| Rule                                       | Why                             |
| ------------------------------------------ | ------------------------------- |
| Money in paise (integer). No floats.       | GST reconciliation accuracy     |
| Weights in grams (integer). No floats.     | Loose-item calculation accuracy |
| Soft deletes only on financial records     | GST 6-year archival mandate     |
| All new endpoints have OpenAPI decorators  | API-first discipline            |
| No secrets in code or committed .env files | Security                        |
| TenantGuard on all shop-scoped endpoints   | Multi-tenant data isolation     |
| No `console.log` in production code        | Use NestJS Logger               |
| Unit test coverage ≥ 80% on changed files  | Quality gate                    |

See [.kiro/steering/coding-standards.md](./.kiro/steering/coding-standards.md) for full standards.

---

## Running Tests Locally

`npm run test:coverage` first verifies that the API and GST utility workspaces
define real Jest coverage commands and that Turborepo schedules both tasks.
Missing, ambiguous, or placeholder tasks fail rather than yielding a false-green
coverage run.

The API container builds from the repository root with Node 22. Its production
image retains Prisma but removes unused bundled npm/corepack tooling. Container
migrations therefore use
`node node_modules/prisma/build/index.js migrate deploy --schema services/api/prisma/schema.prisma`,
not `npx`. CI builds and scans the image without AWS access, then verifies
startup, HTTP 200 health, and repeatable migrations using an isolated synthetic
PostgreSQL fixture. Docker context excludes private/local and generated files.

```bash
# All unit tests
npm run test

# Single package
npm run test -w services/api

# With coverage
npm run test:coverage

# CDK infrastructure tests
cd infra/aws && npm test

# Watch mode (development only)
npm run test -w services/api -- --watch
```

## Running the Docs Site Locally

For standalone AWS sandbox provisioning, cost estimation, and teardown, see
the [sandbox operations runbook](./infra/aws/README.md). Lifecycle commands
are separate operator actions, never deployment steps; detailed estimates
and approval evidence remain private.

```bash
# Install docs dependencies (first time)
npm install

# Start the docs dev server (copies ADRs, then starts VitePress)
npm run dev -w @khatavani/docs

# Build the static site
npm run build -w @khatavani/docs
```

The docs site runs at http://localhost:5173 (or the next available port).
ADRs are automatically copied from `docs/adr/` into the site on each start.

The GitHub Pages workflow builds the sandbox site with the `/dev/` base path
and publishes it at `https://sandbox.khatavani.in/dev/docs/`. It runs on pushes
to `develop`; the `github-pages` environment must allow deployments from
`develop`. The URL becomes available after a successful deployment.

## Verifying Sandbox AWS Access

The manually triggered **Verify Sandbox AWS Read Access** workflow checks
authentication for the read-only role in the protected `sandbox` environment.
It requires the `AWS_READ_ROLE_ARN` environment secret, the `develop` branch,
and environment reviewer approval. Optionally select `check_prerequisites` to
check for an existing default VPC and regional `t3.small` EC2 and PostgreSQL
16 `db.t3.micro` RDS offerings in `us-east-2`. The check requires read access
to the relevant EC2 and RDS describe APIs and does not print resource IDs.
Regional offerings do not guarantee quota or capacity. The workflow does not
check account billing, credits, resource ownership, or actual availability,
call Cost Explorer, or create AWS resources.

GitHub requires a manually triggered workflow to exist on the repository's
default branch before it can be dispatched. Once it is available there and on
`develop`, run it from `develop` and approve the environment deployment.

## Synthesizing the Sandbox Edge

The sandbox edge CDK app is separate from the existing dev/prod stack. To
synthesize it without AWS access, install the locked dependencies in
`infra/aws` and use a dummy account ID:

```bash
cd infra/aws
npm ci
(
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_DEFAULT_PROFILE
  unset AWS_ROLE_ARN AWS_WEB_IDENTITY_TOKEN_FILE AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_CONTAINER_CREDENTIALS_FULL_URI
  unset AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE
  export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_EC2_METADATA_DISABLED=true
  export AWS_REGION=us-east-2 AWS_DEFAULT_REGION=us-east-2
  export CDK_DEFAULT_ACCOUNT=123456789012 CDK_DEFAULT_REGION=us-east-2
  npm run synth:sandbox-edge -- --quiet
)
```

The template creates one API-only distribution for
`api.sandbox.khatavani.in`, with caching disabled and HTTPS required for its
application origin. It does not configure or proxy GitHub Pages; preserve the
existing direct Pages hostname and DNS. Sandbox teardown must not remove the
persistent distribution. The distribution forwards all paths to the origin;
the sandbox origin must not expose Grafana publicly. The owner approved a
bounded sandbox scope; verify its private approval, certificate, DNS and origin
routing before deployment. CloudFront forwards the viewer Host header. The
origin's trusted TLS certificate must match either
`origin.sandbox.khatavani.in` or `api.sandbox.khatavani.in`, and its virtual
host must support the latter. Verify origin TLS and forwarding before cutover.
Scope changes require renewed approval.

The stack requires an existing API-hostname ACM certificate in `us-east-1`.
It does not create the certificate, DNS records, application origin, deployment
pipeline, or per-build smoke tests. It uses asset-free legacy synthesis without
the default CDK bootstrap roles; adding file or image assets fails until an asset
strategy is designed. Tests also require the template to fit CloudFormation's
51,200-byte inline limit. Synthesis does not specify a CloudFormation execution
role; deployment could use the caller's credentials or a previously associated
stack role. Origin TLS, DNS cutover and rollback, and least-privilege deployment
permissions must be validated and separately approved before any deployment.
Do not bootstrap or deploy this stack as part of the offline check.

---

## Architecture Decisions

When you make a significant architecture decision:

1. Create a new ADR in `docs/adr/ADR-NNN-title.md` using the template below
2. Status: `Proposed` → get sign-off → `Accepted`
3. Reference the ADR in the PR description

```markdown
# ADR-NNN: Title

**Date:** YYYY-MM-DD
**Status:** Proposed | Accepted | Deprecated | Superseded by ADR-NNN
**Deciders:** [Names]
**Tags:** [relevant tags]

## Context

## Decision

## Consequences

## Alternatives Considered
```

---

## Questions?

Kiro is the first point of contact. Open a GitHub Issue with the `spike` template if investigation is needed before writing code.
