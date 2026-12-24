#!/usr/bin/env bash
set -euo pipefail

image="${1:?API image is required}"
network=""
database=""
api=""

cleanup() {
  status=$?
  trap - EXIT
  for id in "${api}" "${database}"; do
    if [[ -n "${id}" ]] && ! docker rm --force "${id}" >/dev/null; then
      echo "::error::Failed to remove an image-test container."
      if [[ "${status}" -eq 0 ]]; then status=1; fi
    fi
  done
  if [[ -n "${network}" ]] && ! docker network rm "${network}" >/dev/null; then
    echo "::error::Failed to remove the image-test network."
    if [[ "${status}" -eq 0 ]]; then status=1; fi
  fi
  exit "${status}"
}
trap cleanup EXIT

network="$(docker network create "khatavani-image-test-${RANDOM}-${RANDOM}")"
password="$(openssl rand -hex 24)"
export TEST_API_PASSWORD="$(openssl rand -hex 24)"
export TEST_KEYCLOAK_PASSWORD="$(openssl rand -hex 24)"
export TEST_MIGRATION_PASSWORD="$(openssl rand -hex 24)"
echo "::add-mask::${password}"
echo "::add-mask::${TEST_API_PASSWORD}"
echo "::add-mask::${TEST_KEYCLOAK_PASSWORD}"
echo "::add-mask::${TEST_MIGRATION_PASSWORD}"
database="$(docker run --detach --network "${network}" --network-alias ci-postgres \
  --env POSTGRES_USER=khatavani_ci --env POSTGRES_DB=khatavani \
  --env "POSTGRES_PASSWORD=${password}" postgres:16-alpine)"
ready=false
for attempt in {1..60}; do
  if docker exec "${database}" pg_isready --username khatavani_ci --dbname khatavani >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "${ready}" != true ]]; then
  echo "::error::Synthetic image-test database did not become ready."
  exit 1
fi

export DATABASE_URL="postgresql://khatavani_ci:${password}@ci-postgres:5432/khatavani"
docker run --rm "${image}" sh -c \
  'test ! -e /usr/local/lib/node_modules/npm && test ! -e /usr/local/lib/node_modules/corepack && node -e "if (process.versions.node.split(\".\")[0] !== \"22\") process.exit(1)"'
initial_roles() {
  PYTHONPATH=scripts python -c \
    'import os,sys; from sandbox_database import initial_roles_sql; sys.stdout.buffer.write(initial_roles_sql("ci_api", os.environ["TEST_API_PASSWORD"], "ci_keycloak", os.environ["TEST_KEYCLOAK_PASSWORD"], "ci_migration", os.environ["TEST_MIGRATION_PASSWORD"]))'
}
initial_roles | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
  node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma
if initial_roles | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
    node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma; then
  echo "::error::Existing sandbox roles were unexpectedly adopted."
  exit 1
fi
privileges="$(docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --tuples-only --no-align --command \
  "SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('ci_api','ci_keycloak','ci_migration') AND (rolsuper OR rolcreatedb OR rolcreaterole)) AND NOT has_schema_privilege('ci_api','keycloak','USAGE') AND NOT has_schema_privilege('ci_api','public','CREATE') AND NOT has_database_privilege('ci_api','khatavani','CREATE') AND NOT has_database_privilege('ci_keycloak','khatavani','CREATE') AND has_database_privilege('ci_migration','khatavani','CREATE')")"
if [[ "${privileges}" != t ]]; then
  echo "::error::Synthetic database roles have unexpected privileges."
  exit 1
fi
export DATABASE_URL="postgresql://ci_keycloak:${TEST_KEYCLOAK_PASSWORD}@ci-postgres:5432/khatavani"
for attempt in 1 2; do
  PYTHONPATH=scripts python -c 'from sandbox_database import KEYCLOAK_SCHEMA_SQL; print(KEYCLOAK_SCHEMA_SQL, end="")' \
    | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
      node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma
done
schema_owner="$(docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --tuples-only --no-align --command "SELECT count(*) FROM pg_namespace WHERE nspname = 'keycloak' AND nspowner = 'ci_keycloak'::regrole")"
if [[ "${schema_owner}" != 1 ]]; then
  echo "::error::Synthetic Keycloak schema ownership check failed."
  exit 1
fi
docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --set ON_ERROR_STOP=1 --command \
  "CREATE ROLE synthetic_wrong_owner; ALTER SCHEMA keycloak OWNER TO synthetic_wrong_owner;"
if PYTHONPATH=scripts python -c 'from sandbox_database import KEYCLOAK_SCHEMA_SQL; print(KEYCLOAK_SCHEMA_SQL, end="")' \
    | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
      node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma; then
  echo "::error::Synthetic Keycloak schema with the wrong owner was accepted."
  exit 1
fi
docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --set ON_ERROR_STOP=1 --command "ALTER SCHEMA keycloak OWNER TO ci_keycloak;"
export DATABASE_URL="postgresql://ci_migration:${TEST_MIGRATION_PASSWORD}@ci-postgres:5432/khatavani"
for attempt in 1 2; do
  docker run --rm --network "${network}" --env DATABASE_URL "${image}" \
    node node_modules/prisma/build/index.js migrate deploy --schema services/api/prisma/schema.prisma
done
runtime_grants() {
  PYTHONPATH=scripts python -c 'import sys; from sandbox_database import runtime_grants_sql; sys.stdout.buffer.write(runtime_grants_sql("ci_api"))'
}
runtime_grants | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
  node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma
privileges="$(docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --tuples-only --no-align --command \
  "SELECT has_table_privilege('ci_api','public.shops','SELECT') AND has_table_privilege('ci_api','public.shops','INSERT') AND has_table_privilege('ci_api','public.shops','UPDATE') AND has_table_privilege('ci_api','public.shops','DELETE') AND NOT has_table_privilege('ci_api','public._prisma_migrations','SELECT,INSERT,UPDATE,DELETE')")"
if [[ "${privileges}" != t ]]; then
  echo "::error::API table privileges were not restricted as expected."
  exit 1
fi
docker exec --env "PGPASSWORD=${TEST_API_PASSWORD}" "${database}" psql \
  --username ci_api --dbname khatavani --set ON_ERROR_STOP=1 --command \
  "BEGIN; INSERT INTO shops (id, name, slug, updated_at) VALUES ('00000000-0000-0000-0000-000000000001', 'Synthetic', 'synthetic', now()); SELECT count(*) FROM shops; ROLLBACK;"
docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --set ON_ERROR_STOP=1 --command "CREATE TABLE public.synthetic_wrong_owner (id integer);"
if runtime_grants | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
    node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma; then
  echo "::error::Grants accepted a public table owned by another user."
  exit 1
fi
docker exec "${database}" psql --username khatavani_ci --dbname khatavani \
  --set ON_ERROR_STOP=1 --command "DROP TABLE public.synthetic_wrong_owner;"
export DATABASE_URL="postgresql://ci_api:${TEST_API_PASSWORD}@ci-postgres:5432/khatavani"
api="$(docker run --detach --network "${network}" --env DATABASE_URL \
  --env NODE_ENV=production --env KEYCLOAK_URL=http://localhost:8080 \
  --env KEYCLOAK_REALM=khatavani --env KEYCLOAK_CLIENT_ID=khatavani-api "${image}")"
healthy=false
for attempt in {1..60}; do
  if docker exec "${api}" node -e \
    "require('node:http').get('http://127.0.0.1:3000/api/v1/health',r=>{r.resume();process.exitCode=r.statusCode===200?0:1}).on('error',()=>{process.exitCode=1})" \
    >/dev/null 2>&1; then
    healthy=true
    break
  fi
  sleep 2
done
if [[ "${healthy}" != true ]]; then
  echo "::error::Built API image did not return HTTP 200 from its health endpoint."
  exit 1
fi
echo "API image startup, HTTP 200 health, Keycloak schema setup, and repeatable Prisma migrations passed."
