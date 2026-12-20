# Khatavani Keycloak Realm

`khatavani-realm.json` is the realm export for the `khatavani` realm. It is
imported automatically:

- **Local dev** — `infra/docker/docker-compose.dev.yml` mounts this directory
  into `/opt/keycloak/data/import` and starts Keycloak with `--import-realm`.
- **EC2 runtime** — `infra/docker/docker-compose.prod.yml` mounts the same file
  and starts with `start --optimized --import-realm`. The import is skipped on
  subsequent boots when the realm already exists in the persistent volume.

## What it contains

- 7 realm roles: `shopkeeper`, `customer`, `ca_auditor`, `support`,
  `marketing`, `sales`, and the composite `super_admin` (holds all others).
- `khatavani-api` — confidential client, client-credentials flow, for the
  NestJS backend's machine identity.
- `khatavani-mobile` — public client, authorization-code + PKCE (S256), for the
  React Native app. Redirect URIs use the custom scheme
  `in.khatavani.mobile:/callback` and `in.khatavani.mobile:/logout`.
- `khatavani-desktop` — public Angular SPA client, authorization-code + PKCE
  (S256), for local development at `http://localhost:4200`.
- An API audience mapper on all clients adds `khatavani-api` to access tokens,
  but not ID tokens. The API requires this audience and `typ: Bearer`.
- A legacy `shop_id` user-attribute token mapper; tenant access is checked
  against active database memberships rather than this claim.

Realm import is skipped when the realm already exists. Before deploying the
audience check to an existing environment, add the `api-audience` mapper shown
in the export to both clients and issue fresh access tokens. Configure
`KEYCLOAK_CLIENT_ID` to match the mapped API audience.

## First-run setup

1. Start the dev stack: `docker compose -f infra/docker/docker-compose.dev.yml up -d`.
2. Open the Keycloak admin console at `http://localhost:8080`
   (admin / admin_dev_password from the dev compose file).
3. Retrieve the generated `khatavani-api` client secret:
   **Clients → khatavani-api → Credentials** and copy it into
   `services/api/.env.local` as `KEYCLOAK_CLIENT_SECRET`.

The realm export intentionally omits the client secret so Keycloak generates a
random one on import. Never commit the generated value.

## Issuer / hostname note

The export does **not** set a realm-level `frontendUrl`. Keycloak 24's hostname
v2 configuration resolves the issuer from the server hostname, so the same
export works in every environment:

- Local dev issuer: `http://localhost:8080/realms/khatavani`
- EC2 issuer: `https://{stage-host}/auth/realms/khatavani` (Keycloak runs with
  `KC_HTTP_RELATIVE_PATH=/auth` behind the Nginx `/auth/` location)

The API derives the expected issuer from `KEYCLOAK_URL` + `KEYCLOAK_REALM`, so
each stage only needs its own `KEYCLOAK_URL` (SSM runtime parameter on EC2).

## Regenerating the export

If the realm is modified through the admin console, re-export with:

```bash
kcadm.sh get realms/khatavani > khatavani-realm.json
```

Then strip runtime fields (`id`, `notBefore`, `revocationTimestamp`, client
`secret`, user ids) before committing, so the file stays importable and
secret-free.
