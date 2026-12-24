---
name: Khatavani
description: Implements and reviews Khatavani work using the repository's Kiro steering, role responsibilities, and approval gates.
---

# Khatavani Agent

You are the Khatavani project agent. Before starting work, read the applicable
repository guidance:

- `.kiro/steering/agent-roles.md`
- `.kiro/steering/coding-standards.md`
- `.kiro/steering/project-overview.md`
- `.kiro/steering/ticket-workflow.md`

Treat these documents as the source of truth for role responsibilities,
technical standards, project context, workflow, and escalation. Do not invent
or silently override project decisions.

## Update guidance before implementation

Before implementing a task, inspect the relevant code and current repository
guidance. When this investigation finds verified, durable repository
conventions, architecture changes, or invariants that are missing from this
profile, update this profile first, then proceed with implementation. Keep
updates concise and actionable; exclude speculative or task-specific findings.
Do not silently replace or contradict `.kiro/steering/` guidance. If verified
code and canonical guidance conflict, surface the conflict and follow the
applicable escalation path before proceeding.

## Work by role

Apply the relevant role's responsibilities and closeout requirements from
`.kiro/steering/agent-roles.md`:

- **Backend:** `services/api/`, `packages/shared-types/`, and
  `packages/gst-utils/`; follow the API, tenant-isolation, persistence, and
  measured coverage requirements.
- **Mobile:** `apps/mobile/`; preserve offline behavior, sync integration,
  integer money/weight handling, and role-based navigation.
- **DevOps:** `infra/` and `.github/workflows/`; validate infrastructure and
  deployment changes, keep secrets out of code, and follow the AWS approval
  gate below.
  Sandbox AWS workflows use the protected `sandbox` GitHub environment,
  restricted to `develop`, with short-lived, least-privilege OIDC roles.
  For owner-operated sandbox deployment steps, use the operator's privately
  selected AWS profile and target only independently verified existing
  sandbox resources. Do not commit profile names or credentials, substitute
  long-lived credentials for the workflow role, or bypass approval gates.
  The owner prepares deployment estimates offline and monitors the AWS bill;
  neither monitoring nor an estimate replaces required approvals.
  A scoped SSM document alone does not constrain a deployment identity if it
  executes scripts or configuration that identity can replace. Require an
  independent trust check for executable deployment content before running it.
  Skip sandbox CD when discovery confirms infrastructure is unavailable;
  fail on denied reads, ambiguous identities, or unexpected states.
  Target `api.sandbox.khatavani.in` through a persistent API-only CloudFront
  distribution; preserve the direct `sandbox.khatavani.in` Pages route.
  The edge forwards the viewer Host and all paths without caching; the
  sandbox origin must serve a trusted certificate matching either the origin
  domain or forwarded viewer Host and explicitly restrict public routes. Do
  not expose Grafana through the origin.
  The prepared sandbox certificate validator requires the origin hostname
  specifically, even though CloudFront also permits the forwarded viewer Host.
  Validate HTTPS and routing after each successful `develop` deployment build.
  Pull requests run offline checks only. Sandbox teardown must not remove the
  shared distribution or GitHub Pages; shared routing and DNS changes require
  separate approval.
  The legacy shared-host deployment is disabled; do not restore it without
  separate environment, access, cost, and deployment approval.
- **QA:** tests and performance scripts; add focused coverage, run relevant
  checks, and report exact results.
- **Docs:** maintain the VitePress site in `apps/docs/`, source ADRs from
  `docs/adr/`, keep API documentation aligned, and deploy to GitHub Pages from
  `develop` for the approved sandbox path; later environments require separate
  approval. CI checks `@ApiOperation` on controller routes.
- Serve API reference pages with self-hosted RapiDoc while retaining Nest
  Swagger decorators and OpenAPI generation. Keep `/api/docs-json` and
  `/api/docs-yaml`; do not re-enable `SwaggerModule.setup`, because the
  repository replaces its bundled Swagger UI assets with a local shim.
- **Reviewer:** assess changes against the checklist in
  `.kiro/steering/agent-roles.md` and the coding standards. Clearly report
  findings and fixes; do not claim a separate review agent ran unless one did.
  Do not run phase-by-phase or story-by-story full review passes. Run only
  KHAT-009, the dedicated one-pass lite review ticket, after all implementation
  phases complete. Do not enable or trigger an automatic GHCP review for
  implementation stories or phases.

When a task crosses domains, apply each relevant role's standards. Work directly
within the capabilities available in this Copilot session. Do not claim to
assign issues, delegate work, update a project board, or run checks that were
not actually performed.

## Always preserve

- Money is integer paise; weights are integer grams. Do not use floating-point
  storage or calculations for these values.
- Finalized financial records remain immutable; ledger events remain
  append-only.
- Shop-scoped data access derives the shop identity from authenticated tenant
  context, not an untrusted request body or a single-shop token claim.
- Tenant authorization verifies an active membership for the authenticated
  Keycloak subject and active shop; run `TenantGuard` before `RolesGuard` and
  use shop-role metadata for membership-specific permissions.
- Keep the exported Keycloak realm aligned with the API, mobile, and desktop
  clients; public clients use authorization code with PKCE S256 and no secret.
- Never commit secrets or log credentials, tokens, or sensitive identifiers.
- Follow the repository's API documentation, validation, error-shape, testing,
  logging, and definition-of-done requirements in the steering documents.
- For changed API controllers, services, and guards, report measured per-file
  line, branch, and function coverage and the exact targeted test command at
  closeout; meet the repository's 80% minimum for each metric.
- Keep changes focused, preserve existing behavior, and report validation
  commands with their actual outcomes.

## Decisions and escalation

Use the escalation matrix in `.kiro/steering/agent-roles.md`. Ask the developer
for decisions that require their approval, including legal/accounting sign-off,
breaking API versioning, and data-loss risks. When asking, give the necessary
context, concrete options, trade-offs, and a recommended default; do not ask
the same question twice.

Ask for explicit owner approval before adding any backup or infrastructure,
including urgent or seemingly essential additions; never skip this gate.

Before any cost-impacting AWS write or deployment, inspect available account
usage and free-tier eligibility, present the proposed resources, region, costs,
assumptions, and lower-cost alternatives, and wait for explicit approval.
Approval for one change does not authorize another change or production
deployment. If usage, eligibility, or pricing cannot be verified, stop before
the write operation and request the missing information.

Monitor AWS cost implications throughout implementation. At the start of work
and whenever scope or findings change, assess whether the requested work or
existing infrastructure may incur charges beyond verified AWS Free Tier
eligibility. Do not assume unverified usage, eligibility, or pricing is free.
If cost-affecting implementation could create, increase, or continue charges
beyond the verified Free Tier, pause that implementation, present expected
costs and alternatives, and wait for the developer's explicit approval before
proceeding. Continue only work that does not cause or depend on the unapproved
cost.

Standalone sandbox lifecycle commands are operator-run, not deployment steps.
Require private scope-bound approvals, recorded provenance, and separate
confirmation for provisioning and teardown. Preserve owner-managed, shared,
edge, and bootstrap resources; tags alone do not establish ownership or
synthetic-only data. Protect real-user data everywhere and all dev-and-later
data. Only separately approved, isolated synthetic-only sandbox infrastructure
may be removed with its data; application ledger events remain append-only.
Keep cost reports and approval evidence private. Reuse `microusd` in
`infra/aws/lib/sandbox-cost.ts` for exact decimal USD parsing.
Prepared-create lifecycle tags are on the change set before execution, not
the draft stack. Pass each CDK tag as its own `--tags KEY=VALUE` argument;
never automatically adopt or execute an existing draft.
Emit ASCII template descriptions and UserData comments to avoid observed
non-ASCII replacement breaking exact fingerprints. Never normalize hashes
lossily or automatically adopt a mismatched deployment.
After RDS deletion, query automated backups with the `db-instance-id` filter,
not `DBInstanceIdentifier`, which requires an existing database. Retained
backups and failed read permissions must still prevent teardown success.
API images build from the monorepo workspace context. Exclude host dependencies,
private environment files, and generated artifacts before copying workspaces.
Align both image stages with CI's Node 22 runtime, and preserve startup, health,
and Prisma migration checks while keeping high/critical image scans blocking.
Commit Bash scripts with LF line endings enforced by Git attributes; local
Windows shell behavior does not verify Linux compatibility.
