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

> ⚠️ **Cost note:** These are planning assumptions, not verified account
> entitlements or a complete account-specific estimate. The owner approved the
> projected sandbox baseline; verify usage and eligibility before AWS writes.
> Separate environments, retained resources, and shared routing can incur
> additional charges and require their own applicable approvals.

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
- Phase 0 requires a verified sandbox deployment; Phase 1 uses the same
  protected sandbox pipeline.
- Target sandbox CI in `us-east-2`: merge to `develop` → scans and tests →
  provision → deploy → application tests. Keep sandbox resources running for
  owner-monitored testing. Any later teardown must be separately triggered and
  approved and may remove only verified synthetic-only sandbox resources. Cloud
  writes require the protected sandbox environment and the AWS cost gate.
- Report failed tests, failed cleanup, residual resources, and possible charges.
  Preserve shared routing, DNS, GitHub Pages, and all non-sandbox data.
- After all implementation phases pass, require owner approval before automatic
  promotion from `develop` to `main`; use `develop` and sandbox during those
  phases. Dev, QA, staging, and production require separate protected
  environments, release-specific sign-offs, and approvals.
- Promote the same identifiable immutable release artifact from `main` through
  dev → QA → staging → production, without skipping a stage or its sign-off.
- The existing `main` deployment workflow is not the sandbox pipeline and must
  be made safe and gated before promotion.
- Security scans: Trivy, Semgrep, npm audit (all free)

### Task 3: AWS Infrastructure Bootstrap

- Sandbox baseline: EC2 `t3.small`, PostgreSQL `db.t3.micro`, DynamoDB, S3,
  CloudWatch and supporting resources; the existing dev/prod CDK must not be
  deployed unchanged.
- AWS CDK (TypeScript) in `infra/aws/`
- AWS Parameter Store for all secrets
- Owner approved the projected sandbox baseline; verify actual account usage,
  Free Tier eligibility, final permissions, and residual costs before AWS
  writes. Shared routing/DNS, other environments, and teardown remain separately
  controlled and approved.
- Use synthetic data only in sandbox. Keep resources running for owner-monitored
  testing; teardown must establish
  resource ownership and data classification; tags alone are insufficient.
  Protect shared resources and all dev, QA, staging, production, and real-user
  data. Dev and later environments are persistent and require separate approval.
- Each recreated sandbox starts fresh: automate migrations and required
  synthetic seed or tool configuration through version-controlled scripts.

### Task 4: Docker Compose Stack on EC2

- Keycloak + PowerSync + NestJS API + Grafana OSS
- Nginx reverse proxy + Let's Encrypt SSL
- Single `t3.small` sandbox host; validate Docker Compose resource limits.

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

Use the Phase 0 sandbox pipeline for Phase 1 changes and verify deployment and
application tests; this does not authorize dev or production infrastructure.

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
