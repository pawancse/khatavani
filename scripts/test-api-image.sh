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
echo "API image startup, HTTP 200 health, and repeatable Prisma migrations passed."
