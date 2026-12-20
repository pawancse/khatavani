# Khatavani — GitHub Copilot Instructions

These instructions apply to all GitHub Copilot work in this repository. The
`.kiro/steering/` documents are the canonical project guidance; read and follow
the relevant documents before making changes:

- `.kiro/steering/project-overview.md` — product, architecture, stack, and
  business invariants.
- `.kiro/steering/coding-standards.md` — coding, API, database, security,
  logging, and testing requirements.
- `.kiro/steering/ticket-workflow.md` — issue lifecycle, definition of done,
  and development workflow.
- `.kiro/steering/agent-roles.md` — role responsibilities, review checklist,
  escalation matrix, and AWS change approval gate.

Do not silently weaken or contradict those standards. If a task or existing
implementation conflicts with them, explain the conflict and follow the
applicable escalation guidance rather than guessing.

## Core project invariants

- Store money as integer paise and weights as integer grams; never use floating
  point values for stored money or weights.
- Preserve finalized financial records and append-only ledger events; use soft
  deletes where applicable.
- Enforce tenant isolation on shop-scoped API routes, and never trust a
  request-body `shop_id` or single-shop token claim for authorization or data
  access. Verify active user/shop membership and run `TenantGuard` before
  membership-role checks.
- Never hardcode or log secrets, tokens, or sensitive identifiers. Use the
  configured secret-management approach and structured application logging.
- Add and maintain tests and API documentation as required by the coding
  standards. Report measured, targeted coverage evidence when applicable.
- For changed API controllers, services, and guards, report per-file line,
  branch, and function coverage plus the exact targeted command and test count;
  meet the repository's 80% minimum for each metric.
- Keep changes within the requested scope, and do not claim tests, reviews, or
  deployment steps were completed unless they were actually run.
- Do not run full code-review passes after individual stories or phases. A lite,
  bounded, one-pass review is performed only after all implementation phases are
  complete through KHAT-009. Do not enable or trigger automatic GHCP reviews
  for implementation stories or phases.

## Role-aware work

Use the responsibilities in `agent-roles.md` to determine the appropriate
domain practices for backend, mobile, DevOps, QA, documentation, and review
work. The selected Copilot agent should work within its capabilities; do not
claim to have assigned work to another agent or updated GitHub tracking unless
that action was actually available and performed.

Phase 0 requires a verified sandbox deployment; Phase 1 uses the same
protected sandbox pipeline. The owner approved the projected sandbox baseline;
verify account usage and eligibility before AWS writes. Sandbox approval does
not authorize shared DNS changes, other environments, or teardown.
Keep the sandbox running for owner-monitored testing; do not automatically
tear it down.

## Keep agent guidance current

Before implementation, inspect the relevant code and existing guidance. If
that investigation reveals verified, durable repository conventions,
architecture changes, or invariants missing from `.github/agents/khatavani.agent.md`,
update the custom agent profile with those findings before changing
implementation code. Keep additions concise and actionable; do not add
speculative or task-specific details, and do not override the canonical
`.kiro/steering/` guidance. If findings conflict with that guidance, surface the
conflict and follow the applicable escalation path rather than silently
changing either source.

Before any AWS write operation or deployment that could incur cost, follow the
explicit inspection, cost presentation, and approval requirements in
`agent-roles.md`. Never treat an earlier approval as approval for a different
change or production deployment.

Monitor AWS cost implications throughout implementation, not only at deploy
time. Before starting and whenever scope or findings change, assess whether the
requested work or existing infrastructure may incur charges beyond verified
AWS Free Tier eligibility. If account usage, eligibility, or pricing cannot be
verified, do not assume the work is free. Pause any implementation that could
create, increase, or continue charges beyond the verified Free Tier; present
the expected costs and wait for the developer's explicit approval before
proceeding with that cost-affecting implementation. Continue only work that
does not cause or depend on the unapproved cost.
