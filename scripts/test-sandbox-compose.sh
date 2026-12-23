#!/usr/bin/env bash
set -euo pipefail

export SANDBOX_API_IMAGE="example.invalid/sandbox@sha256:$(printf 'a%.0s' {1..64})"
export DYNAMODB_LEDGER_TABLE='synthetic-ledger'
export S3_BUCKET_RECEIPTS='synthetic-receipts'
export SANDBOX_TLS_DIR='/tmp/synthetic-tls'
export SANDBOX_ACME_DIR='/tmp/synthetic-acme'
export SANDBOX_RDS_CA_FILE='/tmp/synthetic-rds-ca.pem'

unset DATABASE_URL KEYCLOAK_DB_URL KEYCLOAK_DB_USERNAME KEYCLOAK_DB_PASSWORD
unset KEYCLOAK_ADMIN KEYCLOAK_ADMIN_PASSWORD GRAFANA_ADMIN_USER GRAFANA_ADMIN_PASSWORD
unset COMPOSE_PROJECT_NAME
work="$(mktemp -d)"
cleanup() {
  rm -f -- "${work}/runtime.env"
  rmdir -- "${work}"
}
trap cleanup EXIT
PYTHONPATH=scripts python -c \
  'import sys; from sandbox_runtime_config import write_env_file; from test_sandbox_runtime_config import VALUES; write_env_file(sys.argv[1], VALUES)' \
  "${work}/runtime.env"

docker compose --env-file "${work}/runtime.env" -f infra/docker/sandbox/docker-compose.yml config --format json \
  | node scripts/check-sandbox-compose.cjs
docker compose --env-file "${work}/runtime.env" -f infra/docker/sandbox/docker-compose.yml config --environment \
  | node -e '
    const assert = require("node:assert/strict");
    const input = require("node:fs").readFileSync(0, "utf8");
    const line = input.split("\n").find((item) => item.startsWith("KEYCLOAK_DB_PASSWORD="));
    assert.equal(line, `KEYCLOAK_DB_PASSWORD=quote"and\\backslash\x27and$dollar`);
  '
