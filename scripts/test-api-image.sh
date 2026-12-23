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
echo "::add-mask::${password}"
database="$(docker run --detach --network "${network}" --network-alias ci-postgres \
  --env POSTGRES_USER=khatavani_ci --env POSTGRES_DB=khatavani_ci \
  --env "POSTGRES_PASSWORD=${password}" postgres:16-alpine)"
ready=false
for attempt in {1..60}; do
  if docker exec "${database}" pg_isready --username khatavani_ci --dbname khatavani_ci >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "${ready}" != true ]]; then
  echo "::error::Synthetic image-test database did not become ready."
  exit 1
fi

export DATABASE_URL="postgresql://khatavani_ci:${password}@ci-postgres:5432/khatavani_ci"
docker run --rm "${image}" sh -c \
  'test ! -e /usr/local/lib/node_modules/npm && test ! -e /usr/local/lib/node_modules/corepack && node -e "if (process.versions.node.split(\".\")[0] !== \"22\") process.exit(1)"'
for attempt in 1 2; do
  PYTHONPATH=scripts python -c 'from sandbox_database import KEYCLOAK_SCHEMA_SQL; print(KEYCLOAK_SCHEMA_SQL, end="")' \
    | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
      node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma
done
schema_owner="$(docker exec "${database}" psql --username khatavani_ci --dbname khatavani_ci \
  --tuples-only --no-align --command "SELECT count(*) FROM pg_namespace WHERE nspname = 'keycloak' AND nspowner = current_user::regrole")"
if [[ "${schema_owner}" != 1 ]]; then
  echo "::error::Synthetic Keycloak schema ownership check failed."
  exit 1
fi
docker exec "${database}" psql --username khatavani_ci --dbname khatavani_ci \
  --set ON_ERROR_STOP=1 --command \
  "CREATE ROLE synthetic_wrong_owner; ALTER SCHEMA keycloak OWNER TO synthetic_wrong_owner;"
if PYTHONPATH=scripts python -c 'from sandbox_database import KEYCLOAK_SCHEMA_SQL; print(KEYCLOAK_SCHEMA_SQL, end="")' \
    | docker run --rm --interactive --network "${network}" --env DATABASE_URL "${image}" \
      node node_modules/prisma/build/index.js db execute --stdin --schema services/api/prisma/schema.prisma; then
  echo "::error::Synthetic Keycloak schema with the wrong owner was accepted."
  exit 1
fi
docker exec "${database}" psql --username khatavani_ci --dbname khatavani_ci \
  --set ON_ERROR_STOP=1 --command "ALTER SCHEMA keycloak OWNER TO khatavani_ci;"
for attempt in 1 2; do
  docker run --rm --network "${network}" --env DATABASE_URL "${image}" \
    node node_modules/prisma/build/index.js migrate deploy --schema services/api/prisma/schema.prisma
done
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
