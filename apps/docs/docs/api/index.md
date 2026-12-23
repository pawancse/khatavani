# API Reference

The Khatavani API is a RESTful NestJS service running at `/api/v1/`.

All endpoints require a Keycloak Bearer token (`Authorization: Bearer <token>`).
For a local API, RapiDoc is at `http://localhost:3000/api/docs` and the
OpenAPI JSON is at `http://localhost:3000/api/docs-json`. A sandbox URL will
be published after its deployment and HTTPS routing are verified.

## Authentication

```
POST /auth/realms/khatavani/protocol/openid-connect/token
```

Mobile app uses PKCE authorization-code flow via `khatavani-mobile` client.  
Machine-to-machine uses client-credentials flow via `khatavani-api` client.

## Base URL

```
http://localhost:3000/api/v1
```

## Versioning

All routes are prefixed with `/api/v1/`. Breaking changes will introduce `/api/v2/` with a migration guide and a deprecation period.

## Error responses

All errors follow this shape:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request"
}
```

## Endpoints

### Authentication

| Method | Path       | Behavior                                                                                    |
| ------ | ---------- | ------------------------------------------------------------------------------------------- |
| `GET`  | `/auth/me` | Returns the persisted/available user profile, realm roles, and `shopId` claim when present. |

The API uses a global `KeycloakAuthGuard`. Requests need `Authorization: Bearer <token>`; the token must be a Keycloak access token (`typ: Bearer`) with the configured API audience. Missing, malformed, incorrectly signed, unsupported-algorithm, wrong-issuer, wrong-audience, or non-access tokens receive `401 Unauthorized`.

### Shops

All `/shops` routes require a valid bearer token. Shop-scoped routes use `TenantGuard` to verify an active database membership for the requested shop; the guard rejects inactive users, memberships, and shops. `support` and `super_admin` may intentionally bypass membership checks for platform operations.

| Method   | Path                                  | Authorization / behavior                                                                            |
| -------- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `POST`   | `/shops`                              | `shopkeeper`, `support`, or `super_admin`; creates a shop and associates the current user as owner. |
| `GET`    | `/shops`                              | Returns the shops associated with the current user.                                                 |
| `GET`    | `/shops/:shopId`                      | Returns an active shop only when tenant access is allowed.                                          |
| `PATCH`  | `/shops/:shopId`                      | Active shopkeepers, `support`, or `super_admin`; updates supplied shop fields; rejects an empty update. |
| `DELETE` | `/shops/:shopId`                      | Active shopkeepers, `support`, or `super_admin`; soft archives the shop and deactivates memberships. |
| `GET`    | `/shops/:shopId/members`              | Lists active memberships for a tenant-authorized shop.                                              |
| `POST`   | `/shops/:shopId/members`              | Active shopkeepers, `support`, or `super_admin`; adds or reactivates a user membership.              |
| `PATCH`  | `/shops/:shopId/members/:keycloakSub` | Active shopkeepers, `support`, or `super_admin`; changes an active member role.                      |
| `DELETE` | `/shops/:shopId/members/:keycloakSub` | Active shopkeepers, `support`, or `super_admin`; deactivates an active membership.                   |

Shop IDs are validated as UUIDs; `keycloakSub` is a Keycloak subject identifier. Shop-scoped mutations require an active `SHOPKEEPER` membership; platform staff bypass the membership-role check. Creating a shop requires a declared realm role. Duplicate shop slug/GSTIN values return `409 Conflict`; missing shops or target membership resources return `404 Not Found`; invalid identifiers or updates return `400 Bad Request`; inactive tenant membership and role failures return `403 Forbidden`.

### Task 8 verification

The full OpenAPI specification is generated from NestJS Swagger decorators. Run the API locally to access RapiDoc and the live specification:

```bash
# Start the API
npm run dev --workspace=services/api

# RapiDoc: http://localhost:3000/api/docs
# OpenAPI JSON: http://localhost:3000/api/docs-json
```

This site contains this overview; interactive endpoint documentation is served by RapiDoc.

Targeted Shop module verification:

```bash
cd services/api
npx jest --runInBand modules/shops/shop.service.spec.ts modules/shops/shops.controller.spec.ts --coverage --collectCoverageFrom=modules/shops/shop.service.ts --collectCoverageFrom=modules/shops/shops.controller.ts
```

Result: 2 suites passed, 35 tests passed. `ShopService` and `ShopsController` each measured 100% lines, branches, functions, and statements.
