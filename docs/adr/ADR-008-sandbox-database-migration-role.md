# ADR-008: Separate Sandbox Database Migration Role

**Date:** 2026-12-24
**Status:** Accepted; deployment not yet verified
**Deciders:** Project developer
**Tags:** sandbox, database, security, deployment

## Context

The existing initial Prisma migration creates the public schema if necessary.
PostgreSQL requires database CREATE privilege for that statement even when the
schema already exists. The API runtime should not retain schema-creation
privileges. Existing migrations must not be changed after they may have run.

## Decision

For the isolated synthetic sandbox, use a separate migration-only database login
to own and migrate public application objects. The API and Keycloak use
different logins; Keycloak owns its own schema. After migrations, grant the API
the application table and sequence access it needs without granting access to
Prisma migration history. Reject unexpected public-object ownership. Protect
the migration credential separately and do not provide it to application
containers.

## Consequences

- An additional credential needs secure provisioning, delivery and rotation.
- Migration and subsequent grant failures block deployment and require
  investigation; a timeout does not establish that the database command
  stopped. Do not automatically reverse migrations.
- This decision does not authorize AWS writes or establish that a database is
  fresh, isolated or synthetic. Verify those prerequisites and obtain separate
  deployment approval.
- Dev and later environments require their own availability, retention and
  credential design.

## Alternative Considered

Temporarily grant database CREATE to the API login during migrations. Rejected:
the running application could use the privilege, and an interrupted
deployment could leave it in place.
