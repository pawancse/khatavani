# ADR-001: Monorepo Structure and Tech Stack Selection

**Date:** 2024-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** architecture, infrastructure, monorepo

---

## Context

Khatavani is a solo-developer project building a POS platform with:
- A mobile app (Android + iOS)
- A desktop web app (CA portal, marketing, support)
- A backend API
- Shared TypeScript types and utilities
- Infrastructure as code
- An AI-orchestrated development workflow (Kiro as master agent)

We need a repository structure that:
1. Maximizes code sharing (types, utilities, constants)
2. Keeps CI/CD manageable for one developer
3. Allows AI tooling (Kiro sub-agents) to operate across the full codebase without context-switching between repos
4. Has a clear path from free-tier AWS to production scale

---

## Decision

Use a **Turborepo monorepo** with the following stack:

| Layer | Technology | Rationale |
|---|---|---|
| Mobile | React Native | Single codebase for Android + iOS; large ecosystem; strong AI tooling support |
| Desktop | Angular | Strict structure suits multi-role dashboards; separate from mobile intentionally |
| Backend API | NestJS (Node.js) | TypeScript everywhere; excellent OpenAPI/Swagger support; modular architecture |
| ORM | Prisma | Type-safe, migration-tracked, works with PostgreSQL |
| Primary DB | PostgreSQL on AWS RDS | Relational integrity for financial data; free tier (20GB) |
| Event Ledger | AWS DynamoDB | Append-only ledger events; free tier (25GB); no UPDATE ever on ledger |
| Offline Sync | WatermelonDB + PowerSync | Proven offline-first; self-hosted PowerSync on EC2 (free) |
| Auth | Keycloak (self-hosted) | Full RBAC; free forever; realm config as code |
| Infra as Code | AWS CDK (TypeScript) | TypeScript everywhere; free to use; native AWS integration |
| CI/CD | GitHub Actions | Free tier sufficient; native GitHub integration |
| Containers | Docker Compose on EC2 t2.micro | Free tier; single host simplicity during dev/beta |
| Build system | Turborepo | Smart caching; parallelized builds; well-supported monorepo tool |

---

## Consequences

**Positive:**
- Single repo = single CI pipeline, shared TypeScript types, easier for Kiro agents to navigate and understand context
- Turborepo remote caching speeds up CI builds significantly
- NestJS + OpenAPI decorators enforce documentation as part of development (no separate spec files to drift)
- Prisma migrations committed to repo = reproducible DB state across environments

**Negative:**
- Monorepo adds initial setup complexity (Turborepo pipeline config)
- Mobile and desktop are intentionally separate apps, so navigation/state management code is duplicated
- Self-hosted Keycloak requires some DevOps attention during setup (Task 5)

## Alternatives Considered

| Alternative | Reason Rejected |
|---|---|
| Separate repos per app | Harder for solo developer; makes AI agent cross-service context expensive |
| Flutter for mobile | React Native chosen for better JavaScript ecosystem alignment with NestJS backend |
| Next.js for desktop | Angular chosen for its strict structure, better for multi-role portal UIs |
| Managed auth (Auth0) | 7,500 MAU free tier too low; Cognito considered but Keycloak gives full RBAC control free |
| AWS AppSync for sync | GraphQL overhead; 250K query/month limit could be hit early at scale |
