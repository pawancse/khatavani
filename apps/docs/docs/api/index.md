# API Reference

The Khatavani API is a RESTful NestJS service running at `/api/v1/`.

All endpoints require a Keycloak Bearer token (`Authorization: Bearer <token>`).  
Interactive documentation is available at `https://khatavani.in/api/docs` (Swagger UI).

## Authentication

```
POST /auth/realms/khatavani/protocol/openid-connect/token
```

Mobile app uses PKCE authorization-code flow via `khatavani-mobile` client.  
Machine-to-machine uses client-credentials flow via `khatavani-api` client.

## Base URL

```
https://khatavani.in/api/v1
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

The API uses a global `KeycloakAuthGuard`. Requests need `Authorization: Bearer <token>`; missing, malformed, incorrectly signed, unsupported-algorithm, or wrong-issuer tokens receive `401 Unauthorized`.

### Shops

All `/shops` routes require a valid bearer token. Shop-scoped routes use `TenantGuard` with the `shop_id` route identifier metadata. A matching token `shop_id` is required; `support` and `super_admin` may intentionally bypass the tenant comparison for platform operations.

| Method   | Path                                  | Authorization / behavior                                                                            |
| -------- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `POST`   | `/shops`                              | `shopkeeper`, `support`, or `super_admin`; creates a shop and associates the current user as owner. |
| `GET`    | `/shops`                              | Returns the shops associated with the current user.                                                 |
| `GET`    | `/shops/:shopId`                      | Returns an active shop only when tenant access is allowed.                                          |
| `PATCH`  | `/shops/:shopId`                      | `shopkeeper`, `support`, or `super_admin`; updates supplied shop fields; rejects an empty update.   |
| `DELETE` | `/shops/:shopId`                      | `shopkeeper`, `support`, or `super_admin`; soft archives the shop and deactivates memberships.      |
| `GET`    | `/shops/:shopId/members`              | Lists active memberships for a tenant-authorized shop.                                              |
| `POST`   | `/shops/:shopId/members`              | `shopkeeper`, `support`, or `super_admin`; adds or reactivates a user membership.                   |
| `PATCH`  | `/shops/:shopId/members/:keycloakSub` | `shopkeeper`, `support`, or `super_admin`; changes an active member role.                           |
| `DELETE` | `/shops/:shopId/members/:keycloakSub` | `shopkeeper`, `support`, or `super_admin`; deactivates an active membership.                        |

Shop IDs and membership IDs are validated as UUIDs where applicable. Duplicate shop slug/GSTIN values return `409 Conflict`; missing shops or active memberships return `404 Not Found`; invalid updates return `400 Bad Request`; role or tenant failures return `403 Forbidden`.

### Task 8 verification

The full OpenAPI specification is generated from NestJS Swagger decorators. Run the API locally to access the live spec:

```bash
# Start the API
npm run dev --workspace=services/api

# Download the OpenAPI JSON
curl http://localhost:3000/api/docs-json -o services/api/swagger.json
```

The sidebar on the left will populate automatically once `swagger.json` is generated and the docs site is rebuilt.

Targeted Shop module verification:

```bash
cd services/api
npx jest --runInBand modules/shops/shop.service.spec.ts modules/shops/shops.controller.spec.ts --coverage --collectCoverageFrom=modules/shops/shop.service.ts --collectCoverageFrom=modules/shops/shops.controller.ts
```

Result: 2 suites passed, 35 tests passed. `ShopService` and `ShopsController` each measured 100% lines, branches, functions, and statements.
