# Khatavani — Phased Implementation Plan

## Problem Statement

Build a zero-hardware, GST-ready POS and local commerce platform for Indian shopkeepers. One developer, AI-orchestrated, mobile-first (React Native), desktop secondary (Angular), API-first backend (NestJS/Node.js), offline-first sync, deployable on AWS free tier with a path to scale at under $50/month post free-tier.

---

## Requirements Summary

| Dimension     | Decision                                                 |
| ------------- | -------------------------------------------------------- |
| Mobile        | React Native (Android + iOS)                             |
| Desktop       | Angular (separate UI)                                    |
| Backend       | NestJS (Node.js) + Python microservices where needed     |
| Offline Sync  | SQLite on device + self-hosted PowerSync on EC2 t2.micro |
| Primary DB    | PostgreSQL on RDS free tier (20GB)                       |
| Event Ledger  | DynamoDB free tier (25GB)                                |
| Auth          | Self-hosted Keycloak on EC2 t2.micro                     |
| CI/CD         | GitHub Actions (free for public/private repos)           |
| Containers    | Docker on EC2 t2.micro (free tier)                       |
| Orchestration | Kiro as master agent + sub-agents per domain             |
| Monitoring    | CloudWatch (free tier) → Grafana OSS on EC2              |
| Cost target   | $0 during dev, under $50/month post free-tier            |
| Timeline      | Quality over speed; beta when stable                     |

---

## AWS Free Tier Usage Map

| Service                 | Free Tier Limit             | Usage                             |
| ----------------------- | --------------------------- | --------------------------------- |
| EC2 t2.micro            | 750 hrs/month               | App server + Keycloak + PowerSync |
| RDS PostgreSQL t3.micro | 750 hrs + 20GB              | Primary database                  |
| DynamoDB                | 25GB + 25 WCU/RCU           | Ledger events                     |
| S3                      | 5GB + 20K GET               | Backups, PDF receipts, assets     |
| CloudWatch              | 10 custom metrics, 5GB logs | Monitoring + alerts               |
| SES                     | 62K emails/month (from EC2) | Notifications                     |
| ECR                     | 500MB/month                 | Docker image registry             |
| Lambda                  | 1M requests/month           | Lightweight async jobs            |
| API Gateway             | 1M calls/month              | API routing                       |

> ⚠️ **Cost note:** Running two EC2 t2.micro instances will split the 750 free hours. Use Docker Compose on a **single** t2.micro to run all services together during dev/beta. Post free-tier, split to t3.small (~$15/month each).

---

## Monorepo Structure

```
khatavani/
├── apps/
│   ├── mobile/          # React Native (Android + iOS)
│   ├── desktop/         # Angular PWA
│   └── docs/            # VitePress documentation site
├── services/
│   ├── api/             # NestJS API Gateway
│   ├── sync/            # PowerSync configuration
│   └── gst-export/      # Python Lambda for GSTR aggregation
├── packages/
│   ├── shared-types/    # Shared TypeScript types/interfaces
│   ├── ui-components/   # Shared UI primitives
│   └── gst-utils/       # GST math utilities (paise/grams integer math)
├── infra/
│   ├── aws/             # AWS CDK stacks (TypeScript)
│   ├── docker/          # Docker Compose files
│   └── keycloak/        # Keycloak realm export JSON
├── .github/
│   ├── workflows/       # GitHub Actions CI/CD workflows
│   ├── ISSUE_TEMPLATE/  # Epic, Story, Issue, Bug, Spike templates
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   └── adr/             # Architecture Decision Records
├── .kiro/
│   ├── steering/        # Kiro steering documents
│   └── hooks/           # Kiro automation hooks
├── turbo.json
├── package.json
├── tsconfig.base.json
├── .eslintrc.js
├── .prettierrc
├── .gitignore
├── README.md
└── CONTRIBUTING.md
```

---

## Development Workflow (AI-Orchestrated)

```
You (Decision Maker)
  └── Kiro (Master Orchestrator)
        ├── Backend Agent      → NestJS API, Prisma, DynamoDB
        ├── Mobile Agent       → React Native, WatermelonDB, offline sync
        ├── DevOps Agent       → GitHub Actions, Docker, AWS CDK
        ├── Reviewer Agent     → Reviews code, proposes best alternatives inline
        ├── QA Agent           → Unit, integration, E2E, k6 load tests
        └── Docs Agent         → OpenAPI, ADRs, VitePress, GitHub Wiki
```

**Key principle:** Reviewer Agent challenges every implementation and proposes the best available alternative inline. It never blocks waiting for user input unless the issue is a security or data-loss risk.

**Ticket flow:**

```
Epic → Feature Stories (OpenAPI spec) → Implementation Issues → Test Issues → Bug Issues → Spikes
```

---

## Phase 0 — Foundation & Tooling Setup

### Task 1: GitHub Repository & Project Board Initialization ✅

- Monorepo scaffold (Turborepo)
- GitHub issue templates (Epic, Story, Bug, Spike)
- Branch protection rules
- Kiro steering documents
- Architecture Decision Records (ADR-001, ADR-002)

### Task 2: CI/CD Pipeline Skeleton (GitHub Actions)

- Lint + type-check on PR
- Unit test on PR
- Build and scan the sandbox deployment image after successful checks.
- Deploy applications only to an already-provisioned sandbox after the protected
  approval gate. Resolve current identifiers and endpoints dynamically from AWS
  outputs or configured parameters; fail if required resources are missing or
  ambiguous. Run migrations, repeatable synthetic setup, and application tests.
- Provisioning and teardown are separate owner-triggered npm commands, never
  deployment or failure-cleanup steps. Keep sandbox resources running until
  separately approved teardown. Dev and later environments require separate
  requirements, data protection, and cost approval.
- Security scans: Trivy, Semgrep, npm audit (all free)

### Task 3: AWS Infrastructure Bootstrap

- Isolated script-owned sandbox in Ohio: EC2 t3.small with encrypted 8 GiB gp3,
  RDS PostgreSQL db.t3.micro/20 GiB gp2, DynamoDB, S3, and CloudWatch.
- AWS CDK (TypeScript) in `infra/aws/`
- AWS Parameter Store for all secrets
- Preserve the separate owner-managed instance, default VPC, shared edge/DNS,
  GitHub Pages, and bootstrap resources. Account eligibility is not inferred
  from resource sizing; require private cost review before AWS writes.
- Fresh databases require automated migrations and synthetic configuration in
  application deployment; infrastructure creation alone is not application
  deployment or measured workload capacity.

### Task 3a (KHAT-041 / #62): Standalone AWS Resource Provisioning Script

- `npm run aws:up` requires sandbox stage, private scope-bound approval, a unique
  operation token, and interactive operator confirmation.
- Prepare and verify a new additions-only change set before executing its exact
  identity; never adopt existing stacks or drafts.
- Record stack/resource/volume provenance and dynamic deployment outputs.
- Owner-operated startup succeeded. Deployment workflows must not invoke it.

### Task 3b (KHAT-042 / #63): Standalone AWS Resource Teardown Script

- `npm run aws:down` requires recorded provenance, matching live inventory,
  separate current approval, and interactive destruction confirmation.
- Delete only verified script-owned, isolated synthetic-only sandbox resources;
  protect real-user data everywhere and all dev-and-later data. Application
  ledger events remain append-only.
- Await deletion and check retained resources, instances, volumes, snapshots,
  backups, S3 versions, ECR images, provider logs, and allocated public IPs.
  Fail on unknown ownership, missing permissions, or residual resources; never
  claim account-wide zero billing.
- Initial owner teardown reached DELETE_COMPLETE. After correcting the RDS
  post-deletion lookup, every residual check passed and deleted state was
  recorded. Final corrected CLI teardown remains deferred until Phase 0 testing.

### Task 3c (KHAT-043 / #64): Sandbox Cost Estimator & Approval Report

- `npm run aws:cost` provides offline forecasts and read-only live metadata,
  dated gross pricing, explicit unknown costs, and private approval examples.
- Use integer micro-USD internally and quoted decimal USD approval allowances.
  Keep detailed estimates, account verification, and approval evidence private.
- `--hours` is a forecast, not an automatic shutdown or spending cap. Historic
  actual billing and usage-dependent pricing remain explicitly unknown; the
  owner monitors actual charges separately.

### Task 4: Docker Compose Stack on EC2

- Prepare an initial sandbox deployment of Keycloak, NestJS API, Grafana OSS,
  and Nginx. Target `api.sandbox.khatavani.in` through the shared CloudFront
  design, preserving GitHub Pages and requiring HTTPS to the origin. Routing
  and origin TLS remain unverified and require separate approval before changes.
- Defer PowerSync configuration and its database prerequisite to Phase 2,
  tracked by #67. The five-service acceptance criterion in #5 remains open;
  the initial four-service deployment does not complete that story.
- Single isolated t3.small sandbox; actual Compose workload capacity still needs
  measurement through the separately approved application deployment.

### Task 5: Keycloak RBAC Configuration

- Realm: `khatavani`
- Roles: shopkeeper, customer, ca_auditor, support, marketing, sales, super_admin
- Realm config exported to `infra/keycloak/`
- API JWT and RBAC guards: `KeycloakAuthGuard`, `RolesGuard`, `TenantGuard`
- Composite roles and shop tenant isolation documented in ADR-006
- Status: ✅ Complete

### Task 6: Documentation-as-Code Setup

- Swagger/OpenAPI via NestJS decorators
- ADRs in `docs/adr/`
- VitePress site → GitHub Pages

---

## Phase 1 — Core API & Data Foundation

### Task 7: Database Schema Design & Migration System

- PostgreSQL schema: shops, users, roles, products, inventory, bills, bill_items, payments, khata_ledger, audit_log
- Prisma ORM with migration tracking
- DynamoDB schema for ledger_events (append-only)
- **Money in paise (integer). Weights in grams (integer). No floats.**

### Task 8: NestJS API — Auth & Multi-Tenant Shop Module

- ✅ Keycloak JWT validation middleware (RS256, realm issuer, JWKS verification)
- ✅ TenantGuard (`shop_id` isolation, with platform staff tenant bypasses)
- ✅ RolesGuard for route-level realm-role enforcement
- ✅ Shop CRUD and user-shop membership management
- Implemented in `services/api/src/modules/auth/` and `services/api/src/modules/shops/`
- **TierGuard coverage:** subscription-tier enforcement is not yet implemented in the workspace.
- **Verification:** targeted Shop module coverage ran with 35 passing tests; `ShopService` and `ShopsController` both report 100% statements, branches, functions, and lines.

### Task 9: Product & Inventory API

- Product catalog CRUD (HSN code lookup)
- Inventory as append-only DynamoDB events
- Loose-item configuration (weight presets, reverse calculator)
- FEFO logic for pharmacy

### Task 10: Billing & GST Engine API

- Bill creation, item addition, GST calculation (CGST/SGST vs IGST)
- Sequential invoice numbers: `SHOP001/2024-25/000001`
- Immutable bill finalization
- Credit note and return workflows

### Task 11: Khata (Credit Ledger) API

- Double-entry udhaar ledger
- Partial payment recording
- WhatsApp/SMS reminders (SES + WhatsApp Business API free tier)

### Task 12: GSTR Export API

- Python Lambda for GSTR-1/3B aggregation
- GSTN JSON schema compliance
- CA sign-off required before go-live

---

## Phase 2 — Mobile App (React Native)

### Task 13: React Native Project Setup + Offline Sync

- WatermelonDB (SQLite-backed, offline-first)
- PowerSync client configuration
- Complete the separately approved sandbox logical-replication and durable
  PowerSync setup tracked by #67; do not modify an existing sandbox through
  `aws:up` or assume a parameter change is effective without verification.
- Keycloak PKCE auth (react-native-app-auth)

### Task 14: Billing Screen — Camera Barcode + Loose Items

- Google ML Kit barcode scanning (react-native-vision-camera)
- Loose-item quick-tap chips + reverse calculator
- UPI QR code on finalization
- WhatsApp receipt via deep link

### Task 15: Inventory & Khata Screens

- Offline stock view + low-stock alerts
- Khata customer list, credit extension, payment recording

### Task 16: Shop Settings, Onboarding & Role-Based UI

- Shop setup wizard (under 3 minutes)
- Pre-load top 200 kirana SKUs
- Role-based screen access

---

## Phase 3 — Desktop App (Angular) & CA Portal

### Task 17: Angular Project Setup + Auth

- Angular Material + Keycloak Angular adapter
- Lazy-loaded routing per role

### Task 18: Dashboard, Reports & GST Export UI

- Sales dashboard (Apache ECharts)
- GSTR-1/3B export UI
- Immutable audit log viewer

---

## Phase 4 — Local Commerce Portal

### Task 19: Shopfront API & Customer-Facing Mobile Screens

- Public shopfront URL: `khatavani.in/shop/{slug}`
- DynamoDB conditional writes for stock reservation locking
- Order state machine: browsing → reserved → confirmed → ready → picked up
- OTP-based pickup verification

---

## Phase 5 — Monitoring, Alerts & Security Hardening

### Task 20: Logging, Monitoring & Alerting

- Winston → CloudWatch structured JSON logging
- Grafana OSS on EC2 (CloudWatch data source)
- CloudWatch alarms: API error rate > 1%, RDS CPU > 80%, EC2 memory > 85%
- ntfy.sh (self-hosted, free) for push alerts

### Task 21: Security Hardening & Compliance

- Input validation (class-validator), rate limiting (NestJS Throttler)
- OWASP headers (Helmet.js)
- CI security pipeline: Trivy, OWASP ZAP, Semgrep, npm audit
- AWS GuardDuty (30-day free trial at beta launch)

---

## Phase 6 — Beta Launch Preparation

### Task 22: Beta Onboarding Toolkit

- Self-onboarding flow (under 10 minutes)
- In-app feedback widget (Tally.so)
- WhatsApp Business broadcast list

### Task 23: Load Testing & Scale Validation

- k6 load tests (50 concurrent shops)
- P95 API latency target: under 500ms
- Scale threshold documentation

---

## Cost Projection

| Period                          | Monthly Cost    | Notes                               |
| ------------------------------- | --------------- | ----------------------------------- |
| Dev phase (0–12 months)         | $0              | AWS free tier covers everything     |
| Post free-tier (~10 shops beta) | ~$25–35/month   | RDS t3.micro $15 + EC2 t3.small $17 |
| Growth (50–100 shops)           | ~$60–80/month   | Add RDS read replica, upgrade EC2   |
| Scale (500+ shops)              | ~$150–200/month | ECS Fargate, Aurora Serverless v2   |

---

## Security & Compliance Checklist

- [ ] Money stored as paise (integer) — no floats
- [ ] Weights stored as grams (integer) — no floats
- [ ] Soft deletes only (deleted_at) — GST 6-year archival
- [ ] Sequential invoice numbers — no gaps, no duplicates
- [ ] Immutable finalized bills — amendment bills only
- [ ] RBAC enforced at API level (TenantGuard + role guards)
- [ ] All secrets in AWS Parameter Store — none in code
- [ ] Trivy container scan in CI
- [ ] Semgrep SAST in CI
- [ ] OWASP ZAP DAST — weekly scheduled scan
- [ ] CA sign-off on GST math before Phase 1 go-live

---

_Last updated: Phase 0 Task 1 initialization_
_Status: Phase 0 — In Progress_
