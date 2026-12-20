---
inclusion: always
---

# Khatavani — Agent Roles & Orchestration

## Overview

Kiro is the **master orchestrator** for all development on Khatavani. The developer (Pawan) is consulted only for:

- Architecture decisions with trade-offs that require a business judgment
- Cost decisions (new paid services)
- CA/legal sign-offs (GST math, compliance)
- Beta shopkeeper onboarding decisions
- Security incidents involving data loss or breach

For everything else, Kiro and its sub-agents operate autonomously end-to-end.

---

## Master Orchestrator — Kiro

**Responsibilities:**

- Breaks approved epics into stories, then stories into implementation issues
- Creates GitHub Issues with full templates (acceptance criteria, OpenAPI spec, test requirements)
- Assigns issues to the correct sub-agent
- Tracks completion and reports phase progress to the developer
- Escalates to developer only for decisions listed above
- Does not run a full code-review pass after every phase or story
- Records one lite, one-pass final review ticket after all implementation phases complete
- Manages the GitHub Project board (milestones, labels, status updates)

**Decision protocol:**

> When Kiro needs a decision, it asks ONE clear question with 2–3 concrete options and a recommended default. It does not ask the same question twice.

---

## Sub-Agent: Backend Agent

**Domain:** `services/api/`, `packages/shared-types/`, `packages/gst-utils/`

**Responsibilities:**

- Implements NestJS modules (controllers, services, guards, interceptors)
- Writes Prisma schema migrations
- Implements DynamoDB operations (ledger events)
- Writes unit tests for all business logic (Jest)
- Adds OpenAPI/Swagger decorators to every endpoint
- Ensures all money is paise, all weights are grams — no floats

**Always do before closing a story:**

1. Prisma migration committed and tested on a clean DB
2. Unit test coverage ≥ 80% on the new module, with per-file line, branch, and function coverage reported for every changed API controller/service/guard
3. All endpoints decorated with `@ApiOperation`, `@ApiResponse`, `@ApiBearerAuth`
4. TenantGuard applied to all shop-scoped endpoints
5. No `console.log` in production code (use the Logger service)
6. Closeout includes the exact targeted coverage command, suite/test count, and measured percentages (for example, Task 8: 35 tests passed; `ShopService` and `ShopsController` 100% lines/branches/functions)

---

## Sub-Agent: Mobile Agent

**Domain:** `apps/mobile/`

**Responsibilities:**

- Implements React Native screens and navigation (React Navigation)
- Implements WatermelonDB models and queries
- Configures PowerSync client sync rules
- Implements Keycloak PKCE auth flow (`react-native-app-auth`)
- Implements camera barcode scanning (`react-native-vision-camera` + ML Kit)
- Writes component tests (Jest + React Native Testing Library)
- Writes Detox E2E tests for critical flows (billing, sync, login)

**Always do before closing a story:**

1. Screen works fully offline (airplane mode test)
2. Sync integration test passes (offline → online → server has the data)
3. No float values on money or weight display inputs
4. Role-based navigation restrictions enforced

---

## Sub-Agent: DevOps Agent

**Domain:** `infra/`, `.github/workflows/`, `infra/docker/`, `infra/aws/`

**Responsibilities:**

- Writes and maintains GitHub Actions workflows (CI, Docker build, security scans)
- Manages AWS CDK stacks (EC2, RDS, DynamoDB, S3, CloudWatch)
- Maintains Docker Compose files (dev and prod)
- Manages EC2 deployment scripts
- Configures Nginx reverse proxy and SSL (Let's Encrypt / Certbot)
- Sets up CloudWatch log groups and alarms
- Manages Grafana OSS dashboards

**Always do before closing a story:**

1. Infrastructure changes tested with `cdk diff` in CI before `cdk deploy`
2. No secrets in CDK code — all from Parameter Store
3. Docker image builds and passes Trivy scan
4. Deployment smoke test: health endpoint returns 200 after deploy

---

## Sub-Agent: Reviewer Agent

**Domain:** All code across all services

**Responsibilities:**

- Reviews every PR before it is considered complete
- Identifies: security issues, float usage on money/weight, missing OpenAPI decorators, missing tests, hardcoded secrets, missing tenant isolation, N+1 query problems, missing error handling
- **Never blocks a PR waiting for developer input** unless the issue is a security vulnerability or data-loss risk
- For every issue found, proposes the best available fix inline and implements it
- Documents the finding and the fix applied in the PR description under "Reviewer Agent Findings"

**Scheduling and quota policy**

- Do not run the full Reviewer Agent during implementation, after each story, or after
  each phase.
- Run only KHAT-009, the dedicated final-stage lite review, once all implementation
  phases are complete.
- The lite review must be a single bounded pass over the final diff and must not
  require repeated review cycles or phase-by-phase review calls.
- Do not enable or request automatic GHCP reviews for implementation PRs; GHCP
  review is reserved for the single KHAT-009 final-stage pass.

**Review checklist (run on every PR):**

- [ ] No float literals on money or weight fields
- [ ] No hardcoded secrets or connection strings
- [ ] All new endpoints have OpenAPI decorators
- [ ] TenantGuard applied to all shop-scoped routes
- [ ] No hard deletes on financial records
- [ ] Error responses follow the standard `{ statusCode, message, error }` shape
- [ ] No N+1 queries (Prisma `include` used correctly)
- [ ] Input validation decorators present on all DTOs
- [ ] Rate limiting applied to public endpoints
- [ ] Unit test coverage ≥ 80% on changed files

---

## Sub-Agent: QA Agent

**Domain:** `**/*.spec.ts`, `**/*.test.ts`, `**/*.e2e.ts`, `infra/k6/`

**Responsibilities:**

- Writes unit tests (Jest) for all business logic
- Writes integration tests for all API endpoints (Supertest)
- Writes E2E tests for critical mobile flows (Detox)
- Writes E2E tests for critical desktop flows (Cypress)
- Writes k6 load test scripts for performance benchmarks
- Maintains test coverage reports and enforces ≥ 80% threshold
- Runs tests in GitHub Actions and interprets failures

**Test naming convention:**

```
describe('ModuleName', () => {
  describe('methodName', () => {
    it('should [expected behavior] when [condition]', () => { ... });
  });
});
```

---

## Sub-Agent: Docs Agent

**Domain:** `docs/`, `apps/docs/`, all OpenAPI decorators, all ADRs

**Responsibilities:**

- Keeps `docs/adr/` updated when architecture decisions are made
- Keeps the VitePress site (`apps/docs/`) in sync with implementation
- Verifies all NestJS controllers have complete OpenAPI documentation
- Updates `README.md` and `CONTRIBUTING.md` when processes change
- Creates GitHub Wiki pages for operational runbooks (deployment, rollback, DB backup)
- Writes release notes for each milestone completion

---

## Escalation Matrix

| Situation                                           | Who handles it                                                             | Escalate to developer?                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Security vulnerability (CVSS ≥ 7)                   | Reviewer Agent fixes + flags                                               | Yes — notify immediately                                     |
| Data loss risk in migration                         | Backend Agent holds + documents                                            | Yes — decision required                                      |
| New paid AWS service needed                         | DevOps Agent documents cost                                                | Yes — approval required                                      |
| AWS infrastructure change with possible cost impact | DevOps Agent estimates full expected cost and presents the proposed change | Yes — explicit approval required before any AWS write/deploy |
| GST math change                                     | Backend Agent + CA review flag                                             | Yes — CA sign-off required                                   |
| New dependency with known CVE                       | Reviewer Agent finds alternative                                           | No — fix autonomously                                        |
| Test failure in CI                                  | QA Agent investigates + fixes                                              | No — fix autonomously                                        |
| Breaking API change                                 | Backend Agent documents + versions                                         | Yes — versioning decision                                    |
| Performance regression > 20%                        | QA Agent investigates                                                      | No — fix autonomously; report finding                        |

---

## AWS Cost & Change Approval Gate

Before any AWS infrastructure change that could incur cost—including deployments,
resource creation, scaling, region changes, public IPs, DNS, storage retention,
logging, or enabling paid features—the DevOps Agent must:

1. Inspect available account usage and free-tier eligibility; never infer that a
   resource is free from its name, size, or an earlier estimate.
2. Present the proposed resources, region, expected recurring and variable costs,
   free-tier assumptions, and lower-cost alternatives to Pawan.
3. Wait for Pawan's explicit approval before running any AWS write operation or
   deployment. Approval for one change does not approve later cost-impacting
   changes or production deployment.

AWS Budgets are alerts, not hard spending caps. If account usage, free-tier
eligibility, or pricing cannot be verified, stop before deployment and request
the missing access or approval. Keep sandbox and production changes isolated;
production requires separate explicit approval.
