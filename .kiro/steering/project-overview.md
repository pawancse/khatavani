---
inclusion: always
---

# Khatavani — Project Overview

## What is Khatavani?

Khatavani is a zero-hardware, GST-ready POS and local commerce platform for Indian shopkeepers. It turns any Android/iOS phone into a full POS terminal with no hardware investment required.

**Target segments:**
- 🛒 Kirana & Mini-Mart (Phase 0–2 primary focus)
- 💊 Pharmacy / Chemist
- 🍽️ Restaurant / Café / Bakery
- 👕 Apparel & Footwear

---

## Repository Layout

```
khatavani/                        ← Turborepo monorepo root
├── apps/
│   ├── mobile/                   ← React Native (Android + iOS)
│   ├── desktop/                  ← Angular (CA portal, support, marketing)
│   └── docs/                     ← VitePress documentation site
├── services/
│   ├── api/                      ← NestJS API Gateway (primary backend)
│   ├── sync/                     ← PowerSync server configuration
│   └── gst-export/               ← Python Lambda: GSTR-1/3B aggregation
├── packages/
│   ├── shared-types/             ← Shared TypeScript interfaces and enums
│   ├── ui-components/            ← Shared UI primitives (if any cross-app)
│   └── gst-utils/                ← GST math: paise/grams integer math, formatRupees
├── infra/
│   ├── aws/                      ← AWS CDK stacks (TypeScript)
│   ├── docker/                   ← Docker Compose (dev + prod)
│   └── keycloak/                 ← Keycloak realm export JSON
├── docs/
│   └── adr/                      ← Architecture Decision Records
└── .kiro/
    ├── steering/                 ← Kiro context documents (this folder)
    └── hooks/                    ← Kiro automation hooks
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Mobile | React Native (Android + iOS) |
| Desktop | Angular |
| API | NestJS (Node.js / TypeScript) |
| ORM | Prisma (PostgreSQL) |
| Primary DB | PostgreSQL on AWS RDS free tier |
| Event Ledger | AWS DynamoDB (append-only, 25GB free) |
| Offline Sync | WatermelonDB (device) + PowerSync (self-hosted EC2) |
| Auth | Keycloak (self-hosted on EC2, Docker) |
| Infra as Code | AWS CDK (TypeScript) |
| CI/CD | GitHub Actions |
| Containers | Docker Compose on EC2 t2.micro |
| Monitoring | CloudWatch → Grafana OSS |
| AWS Region | Sandbox: us-east-2 (Ohio); later environments require approval |

---

## User Roles

| Role | Description | Primary App |
|---|---|---|
| `shopkeeper` | Owns and operates a shop; full POS access | Mobile + Desktop |
| `customer` | End customer who browses storefront and places orders | Mobile (storefront) |
| `ca_auditor` | Chartered Accountant; view-only access to reports and GST exports | Desktop |
| `support` | Customer support agent; can view shop/customer data | Desktop |
| `marketing` | Views analytics and campaigns | Desktop |
| `sales` | Onboards new shops; views acquisition metrics | Desktop |
| `super_admin` | Platform administrator; full access | Desktop |

---

## AWS Services in Use

| Service | Free Tier | Purpose |
|---|---|---|
| EC2 t2.micro | 750 hrs/month | App server (Docker Compose: API + Keycloak + PowerSync + Grafana) |
| RDS PostgreSQL t3.micro | 750 hrs + 20GB | Primary relational database |
| DynamoDB | 25GB + 25 WCU/RCU | Append-only ledger events |
| S3 | 5GB + 20K GET | PDF receipts, backups, assets |
| CloudWatch | 10 metrics, 5GB logs | Monitoring, structured logs |
| SES | 62K emails/month (from EC2) | Email notifications, reminders |
| ECR | 500MB/month | Docker image registry |
| Lambda | 1M requests/month | GST export aggregation, async jobs |
| API Gateway | 1M calls/month | Optional REST API proxy |
| Parameter Store | Free (standard) | All secrets and config — NEVER in code |

---

## Key Business Rules (Always Enforce)

1. **Money = paise (integer).** ₹1.50 = 150. Zero floats on financial fields.
2. **Weights = grams (integer).** 1.5kg = 1500. Zero floats on weight fields.
3. **Soft deletes only.** GST mandates 6-year archival. `deleted_at` timestamp; never hard-delete finalized records.
4. **Invoice numbers are sequential and gapless** per shop per financial year: `SHOP001/2024-25/000001`.
5. **Finalized bills are immutable.** No updates to finalized bills — only amendment bills.
6. **All secrets in AWS Parameter Store.** Never in code, `.env` files committed to repo, or logs.
7. **Every API endpoint has OpenAPI decorators.** CI enforces this.

---

## Target Sandbox Edge

- Target `api.sandbox.khatavani.in` for the sandbox API through a persistent
  API-only CloudFront distribution. Preserve the existing direct GitHub Pages
  documentation route and DNS at `sandbox.khatavani.in`; require HTTPS on
  viewer and origin connections. The API hostname and routing are not yet
  verified.
- After each successful `develop` deployment build, test HTTPS and routing.
  Pull requests run offline checks only. Cloud writes require the protected
  sandbox environment and the AWS cost and change approval gate.
- The distribution and GitHub Pages are shared infrastructure. Sandbox
  teardown must preserve them and all non-sandbox data. DNS cutover and
  shared-routing changes require separate approval.
- This is a target design, not a deployed pipeline or permission to create
  infrastructure. Later environments need separate requirements and approval.

---

## Current Phase

Standalone `aws:cost`, `aws:up`, and `aws:down` commands operate only the
separate synthetic sandbox in Ohio. Provisioning and teardown require distinct
private scope-bound approvals and operator confirmation; deployment workflows
must consume dynamic outputs without invoking lifecycle commands. Protect the
owner-managed instance, shared edge/DNS, GitHub Pages, bootstrap resources,
real-user data everywhere, and all dev-and-later data. Recreated databases need
repeatable migrations and synthetic configuration during application deployment.
Infrastructure startup and teardown have owner-operated evidence; application
deployment and workload-capacity verification remain pending.

**Phase 0 — Foundation & Tooling Setup** (In Progress)

See `ProjectPlans/implementation-plan.md` for the full phased plan.
