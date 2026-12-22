---
inclusion: always
---

# Khatavani — Ticket & Development Workflow

## Ticket Hierarchy

```
Epic
 └── Story (user-facing feature with OpenAPI spec)
      ├── Implementation Issue (backend / mobile / infra task)
      ├── Test Issue (unit / integration / E2E)
      └── Bug Issue (defect found in story)

Spike (time-boxed investigation — standalone, not under a story)
```

Every piece of work has a GitHub Issue before any code is written.

---

## GitHub Labels

| Label | Color | Meaning |
|---|---|---|
| `epic` | Purple `#7057ff` | Top-level feature initiative |
| `story` | Blue `#0075ca` | User-facing feature with spec |
| `bug` | Red `#d73a4a` | Defect |
| `spike` | Yellow `#e4e669` | Time-boxed investigation |
| `security` | Orange `#e08000` | Security issue or hardening |
| `needs-review` | Grey `#cfd3d7` | Reserved for the final lite review ticket |
| `in-progress` | Green `#0e8a16` | Actively being worked on |
| `blocked` | Dark red `#b60205` | Blocked on a dependency or decision |
| `done` | Dark green `#006b75` | Complete and deployed |
| `phase-0` through `phase-6` | Light grey | Phase membership |
| `backend` | `#bfd4f2` | Owned by Backend Agent |
| `mobile` | `#bfe5bf` | Owned by Mobile Agent |
| `devops` | `#fef2c0` | Owned by DevOps Agent |
| `docs` | `#f9d0c4` | Owned by Docs Agent |
| `ca-review-required` | Orange `#e08000` | Needs CA sign-off before merge |

---

## GitHub Milestones

| Milestone | Description |
|---|---|
| Phase 0: Foundation & Tooling | Repo, CI/CD, AWS infra, Docker, Keycloak, Docs setup |
| Phase 1: Core API | DB schema, Auth, Products, Billing, Khata, GST export |
| Phase 2: Mobile App | React Native app — billing, inventory, khata, onboarding |
| Phase 3: Desktop App | Angular app — CA portal, reports, GST export UI |
| Phase 4: Local Commerce | Public storefront, order management, OTP pickup |
| Phase 5: Monitoring & Security | CloudWatch, Grafana, security hardening |
| Phase 6: Beta Launch | Onboarding toolkit, load testing, go-live |

---

## Story Lifecycle

```
1. Kiro creates the Issue using the story template
2. Issue labeled: story, phase-X, [backend|mobile|devops]
3. Kiro (or developer) creates branch: feature/KHAT-{number}-{slug}
4. Assigned sub-agent implements with unit tests
5. Implementation checks and tests pass; no per-story full review pass
6. PR opened referencing the issue (Closes #NNN)
7. CI pipeline runs: lint → type-check → tests → security scan → build
8. All checks green → merge to develop
9. Issue labeled: done
10. Kiro updates the parent Epic's child story checklist
```

## Final Lite Review Policy

- Do not run the full Reviewer Agent after every story or phase.
- Create one dedicated final-stage ticket, KHAT-009, for the lite review.
- Run the lite review only after all implementation phases are complete.
- Do not enable or trigger automatic GHCP reviews during implementation.
- The lite review is a bounded, one-pass review of the final diff, focused on
  security, tenant isolation, financial and weight precision, secrets, API
  contracts, data-loss risks, and changed-file test coverage.
- Do not use repeated review passes or open parallel review work for phase delivery.

---

## Definition of Done (applies to every story)

- [ ] All acceptance criteria in the issue are met
- [ ] Code implemented and passes implementation tests and CI
- [ ] Unit test coverage ≥ 80% on changed files
- [ ] All CI checks passing (lint, type-check, tests, security scan, build)
- [ ] OpenAPI documentation updated (all new endpoints decorated)
- [ ] ADR created if an architecture decision was made
- [ ] No secrets in code — verified by Semgrep scan
- [ ] Merged to `develop` branch
- [ ] Demo described or recorded in PR

---

## Sprint / Flow

This project uses **continuous flow** (not fixed sprints) because it is a solo-developer project:

- Stories are pulled from the current phase backlog in priority order
- One story is worked at a time per domain (backend, mobile, devops can run in parallel)
- Phase is complete when all stories in that phase's milestone are marked `done`
- Developer reviews completed phase before Kiro starts the next phase's stories

---

## Kiro Interaction Protocol

When Kiro asks for a decision, it always provides:
1. **Context:** Why is this decision needed?
2. **Options:** 2–3 concrete choices with trade-offs
3. **Recommendation:** Which option Kiro recommends and why
4. **Default:** What Kiro will do if no response in 24 hours (for non-blocking decisions)

Kiro never asks the same question twice. Once a decision is made, it is recorded in an ADR and treated as settled.

---

## Current Phase 0 Backlog

| Issue | Title | Agent | Status |
|---|---|---|---|
| KHAT-001 | 🏔️ [Epic] Phase 0: Foundation & Tooling | — | In Progress |
| KHAT-002 | 📖 GitHub Repo & Monorepo Scaffold | DevOps | ✅ Done |
| KHAT-003 | 📖 CI/CD Pipeline Skeleton | DevOps | Pending |
| KHAT-004 | 📖 AWS Infrastructure Bootstrap (CDK) | DevOps | Pending |
| KHAT-005 | 📖 Docker Compose Stack on EC2 | DevOps | Pending |
| KHAT-006 | 📖 Keycloak RBAC Configuration | DevOps + Backend | Pending |
| KHAT-007 | 📖 Documentation-as-Code (VitePress + OpenAPI) | Docs | In Progress |
| KHAT-041 | Standalone AWS Resource Provisioning Script | DevOps | In Progress |
| KHAT-042 | Standalone AWS Resource Teardown Script | DevOps | In Progress |
| KHAT-043 | Sandbox Cost Estimator & Approval Report | DevOps | In Progress |
