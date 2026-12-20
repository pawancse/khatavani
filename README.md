# Khatavani 🛒

> Zero-hardware, GST-ready POS and local commerce platform for Indian shopkeepers.

[![CI](https://github.com/khatavani-app/khatavani/actions/workflows/ci.yml/badge.svg)](https://github.com/khatavani-app/khatavani/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## What is Khatavani?

Khatavani turns any Android/iOS phone into a full POS terminal — no hardware required. Built for Indian shopkeepers with offline-first operation, GST compliance, UPI payments, and WhatsApp receipts.

**Shop segments supported:**

- 🛒 Kirana & Mini-Mart
- 💊 Pharmacy / Chemist
- 🍽️ Restaurant / Café / Bakery
- 👕 Apparel & Footwear

## Tech Stack

| Layer        | Technology                             |
| ------------ | -------------------------------------- |
| Mobile       | React Native (Android + iOS)           |
| Desktop      | Angular                                |
| API          | NestJS (Node.js)                       |
| Database     | PostgreSQL (AWS RDS) + DynamoDB        |
| Offline Sync | WatermelonDB + PowerSync (self-hosted) |
| Auth         | Keycloak (self-hosted)                 |
| Infra        | AWS (free tier → scale)                |
| CI/CD        | GitHub Actions                         |
| Containers   | Docker Compose                         |

## Monorepo Structure

```
khatavani/
├── apps/
│   ├── mobile/          # React Native (Android + iOS)
│   ├── desktop/         # Angular portal (CA, support, marketing)
│   └── docs/            # VitePress documentation site
├── services/
│   ├── api/             # NestJS API Gateway
│   ├── sync/            # PowerSync server config
│   └── gst-export/      # Python Lambda — GSTR-1/3B aggregation
├── packages/
│   ├── shared-types/    # Shared TypeScript types & interfaces
│   ├── ui-components/   # Shared UI primitives
│   └── gst-utils/       # GST math: paise/grams integer math
├── infra/
│   ├── aws/             # AWS CDK stacks
│   ├── docker/          # Docker Compose (dev + prod)
│   └── keycloak/        # Keycloak realm export JSON
└── docs/adr/            # Architecture Decision Records
```

## Getting Started

### Prerequisites

- Node.js >= 20.0.0
- npm >= 10.0.0
- Docker Desktop

### Install

```bash
npm install
```

### Development

```bash
npm run dev          # Start all services in dev mode (via Turborepo)
npm run build        # Build all packages and apps
npm run lint         # Lint all packages
npm run type-check   # TypeScript type check all packages
npm run test         # Run all unit tests
npm run format       # Format all files with Prettier
```

## Key Business Rules

> These are non-negotiable across the entire codebase.

1. **Money is always stored as paise (integer).** ₹1.50 = `150`. Zero floats on financial fields.
2. **Weights are always stored as grams (integer).** 1.5 kg = `1500`. Zero floats on weight fields.
3. **Soft deletes only.** GST mandates 6-year archival. Never hard-delete a finalized record.
4. **Invoice numbers are sequential and gapless** per shop per financial year.
5. **Finalized bills are immutable.** Only amendment bills — no direct updates.
6. **All secrets in AWS Parameter Store.** Never in code or committed `.env` files.
7. **Every API endpoint has OpenAPI decorators.** Enforced by CI.

## Documentation

| Document                | Location                                                                     |
| ----------------------- | ---------------------------------------------------------------------------- |
| **Sandbox docs**        | [sandbox.khatavani.in/dev/docs/](https://sandbox.khatavani.in/dev/docs/) (after deployment) · source: `apps/docs/` |
| Implementation Plan     | [ProjectPlans/implementation-plan.md](./ProjectPlans/implementation-plan.md) |
| Architecture Decisions  | [docs/adr/](./docs/adr/)                                                     |
| API Reference (RapiDoc) | http://localhost:3000/api/docs (local)                                       |
| Coding Standards        | [.kiro/steering/coding-standards.md](./.kiro/steering/coding-standards.md)   |
| Agent Roles             | [.kiro/steering/agent-roles.md](./.kiro/steering/agent-roles.md)             |
| Ticket Workflow         | [.kiro/steering/ticket-workflow.md](./.kiro/steering/ticket-workflow.md)     |
| Contributing Guide      | [CONTRIBUTING.md](./CONTRIBUTING.md)                                         |

## Development Phases

| Phase       | Description                       | Status         |
| ----------- | --------------------------------- | -------------- |
| **Phase 0** | Foundation & Tooling Setup        | ✅ Complete    |
| **Phase 1** | Core API & Data Foundation        | 🔄 In Progress |
| **Phase 2** | Mobile App (React Native)         | ⏳ Pending     |
| **Phase 3** | Desktop App (Angular) & CA Portal | ⏳ Pending     |
| **Phase 4** | Local Commerce Portal             | ⏳ Pending     |
| **Phase 5** | Monitoring & Security Hardening   | ⏳ Pending     |
| **Phase 6** | Beta Launch                       | ⏳ Pending     |

## AWS Infrastructure

All infrastructure runs on AWS free tier during development:

| Service                 | Purpose                       | Free Tier         |
| ----------------------- | ----------------------------- | ----------------- |
| EC2 t2.micro            | App server (Docker Compose)   | 750 hrs/month     |
| RDS PostgreSQL t3.micro | Primary database              | 750 hrs + 20GB    |
| DynamoDB                | Append-only ledger events     | 25GB + 25 WCU/RCU |
| S3                      | PDF receipts, backups, assets | 5GB               |
| CloudWatch              | Logs and monitoring           | 5GB logs          |
| SES                     | Email notifications           | 62K emails/month  |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full development workflow.

## License

MIT © Khatavani
