# ADR-002: Offline-First Sync Strategy

**Date:** 2024-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** mobile, offline, sync, architecture

---

## Context

Indian kirana shops frequently operate in areas with unreliable or intermittent internet connectivity (2G/3G speeds, frequent drops). The POS core must function completely without connectivity — bills must be creatable, inventory must be queryable, and khata must be updatable, all offline. Data must sync reliably when connectivity is restored, with no data loss and no silent conflicts that corrupt financial records.

---

## Decision

Use **WatermelonDB** (SQLite-backed, offline-first ORM for React Native) on the mobile client, paired with a **self-hosted PowerSync server** running as a Docker container on EC2 t2.micro.

### How it works:
1. The React Native app writes all data to WatermelonDB (local SQLite) first, regardless of connectivity
2. WatermelonDB exposes reactive queries — the UI always reads from local DB, never waits for the network
3. PowerSync client (in the React Native app) monitors the local DB change log and pushes changes to the PowerSync server when online
4. PowerSync server applies changes to PostgreSQL (the source of truth) and streams back any changes from other devices
5. Conflict resolution strategy: **server authority on financial records** (bills, payments, khata entries). Last-write-wins on non-financial records (product names, shop settings)

### Data flow:
```
React Native App
  └── WatermelonDB (SQLite) ←→ PowerSync Client
                                     ↕ (differential sync, only changed records)
                              PowerSync Server (EC2 Docker)
                                     ↕
                              PostgreSQL RDS (source of truth)
```

---

## Consequences

**Positive:**
- POS is fully functional with zero connectivity — billing never blocked by network
- WatermelonDB is battle-tested in production (used by major apps)
- PowerSync is open-source, self-hostable, and free — fits within EC2 t2.micro
- Differential sync (only changed records) minimizes data transfer — important for India's mobile data costs
- Reactive queries in WatermelonDB mean the UI is always fast (no network round-trips for reads)

**Negative:**
- Self-hosting PowerSync adds some DevOps complexity (Docker container management)
- Conflict resolution must be designed carefully for financial records
- Initial setup complexity is higher than a purely online app

## Conflict Resolution Rules

| Record Type | Strategy | Reason |
|---|---|---|
| Bills (finalized) | Server authority; client cannot modify | Financial immutability (GST requirement) |
| Bills (draft) | Last write wins | Drafts are pre-commit; conflicts are acceptable |
| Inventory events | Append-only; no conflicts possible | Each event is a unique record |
| Khata entries | Append-only; no conflicts possible | Ledger entries are immutable |
| Product catalog | Last write wins | Non-financial; acceptable |
| Shop settings | Last write wins | Non-financial; acceptable |

## Alternatives Considered

| Alternative | Reason Rejected |
|---|---|
| Custom sync API | Too much custom conflict resolution code for a solo developer; high maintenance |
| AWS AppSync | GraphQL overhead; 250K query/month free limit is too low for active shops |
| Firebase Firestore | Vendor lock-in; unpredictable cost at scale; not offline-first by default |
| CouchDB / PouchDB | Mature but ecosystem less aligned with React Native + NestJS stack |
| Realm (MongoDB) | Commercial; Atlas sync costs at scale; vendor lock-in |
