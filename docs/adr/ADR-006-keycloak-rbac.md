# ADR-006: Keycloak Realm RBAC and NestJS Guard Architecture

**Date:** 2026-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** auth, keycloak, rbac, multi-tenancy, security

---

## Context

Khatavani requires a shared authentication and authorization model across the
NestJS API and React Native/mobile clients. The platform serves multiple shops,
and support and administrative roles must remain distinct from ordinary shop
users.

The initial implementation needs:

- Realm-level roles for shopkeeper, customer, CA auditor, support, marketing,
  sales, and super administrator
- Confidential service authentication for the NestJS API
- Public authorization-code/PKCE authentication for the mobile client
- JWT validation with no shared secret
- Cross-tenant access prevention
- Environment-independent realm configuration

## Decision

Use a self-hosted Keycloak realm named `khatavani` and enforce authorization in
NestJS using a global authentication guard and ordered route guards:

1. `KeycloakAuthGuard` validates the bearer JWT signature and claims.
2. `TenantGuard` verifies an active user membership for the route shop.
3. `RolesGuard` evaluates realm roles and the active membership role.

Platform `support` and `super_admin` roles may bypass tenant membership and
shop-role checks. Deactivated users or memberships cannot access shop-scoped
routes after the change takes effect.

The realm export is stored in `infra/keycloak/khatavani-realm.json` and imported
by Docker Compose on startup. The `khatavani-api` client uses the
client-credentials flow, while `khatavani-mobile` uses authorization code with
PKCE S256.

The realm export does not set a fixed `frontendUrl`. The API derives the
expected issuer from `KEYCLOAK_URL` and `KEYCLOAK_REALM`, allowing the same
realm export to be used in local, sandbox, and production environments. The
development issuer is `http://localhost:8080/realms/khatavani`; production
requests include the configured public Keycloak URL and relative path.

`super_admin` is a composite realm role containing all other realm roles.
Keycloak expands composite roles into `realm_access.roles`, so authorization
decorators only need to inspect the issued role list. `super_admin` and
`support` may intentionally bypass tenant comparison for platform operations.

## Alternatives Considered

### API-Managed Users and Passwords

Rejected. Maintaining password hashing, reset flows, sessions, MFA, federation,
and account lifecycle inside the application adds unnecessary security surface
before product-market fit.

### Role Checks Only Inside Controllers

Rejected. Route-level metadata and reusable guards provide consistent behavior
across modules and make authorization testable without embedding role logic into
every handler.

### Fixed `frontendUrl` in the Realm Export

Rejected for the initial deployment. A fixed hostname would couple the realm
export to one environment and can make issuer validation disagree between
Keycloak and the API. Issuer validation remains environment-specific in
configuration, while realm contents remain reusable.

## Consequences

### Positive

- JWT verification uses Keycloak JWKS and accepts RS256 signatures only.
- The API validates issuer and expiration, and the authorization guards enforce
  role and tenant boundaries.
- One realm export can support local development and AWS stages.
- Composite role expansion keeps authorization checks simple.
- Service-account and mobile clients are explicitly separated.
- Task 8 has concrete implementation in `services/api/src/modules/auth/` and
  `services/api/src/modules/shops/`: `/auth/me`, shop CRUD, membership CRUD,
  global bearer validation, route-role checks, and route tenant checks.
- Targeted Shop module verification has 35 passing tests; `ShopService` and
  `ShopsController` each have 100% line, branch, function, and statement coverage.

### Negative

- Every deployment must configure `KEYCLOAK_URL` and `KEYCLOAK_REALM`
  consistently with the public Keycloak endpoint.
- The realm import may require manual recovery of the generated API client
  secret after a new first run.
- The platform staff tenant-bypass roles are powerful and must be reviewed as
  additional endpoints and workflows are added.
- Realm re-exporting can overwrite manual configuration unless the documented
  import/export workflow is followed.

## References

- `infra/keycloak/khatavani-realm.json`
- `infra/keycloak/README.md`
- `services/api/src/common/guards/`
- `services/api/src/common/decorators/`
