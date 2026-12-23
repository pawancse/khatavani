#!/usr/bin/env bash
set -euo pipefail

export SANDBOX_API_IMAGE="example.invalid/sandbox@sha256:$(printf 'a%.0s' {1..64})"
export DATABASE_URL='postgresql://synthetic:synthetic@db.invalid:5432/sandbox'
export DYNAMODB_LEDGER_TABLE='synthetic-ledger'
export S3_BUCKET_RECEIPTS='synthetic-receipts'
export KEYCLOAK_DB_URL='jdbc:postgresql://db.invalid:5432/sandbox?currentSchema=keycloak'
export KEYCLOAK_DB_USERNAME='synthetic'
export KEYCLOAK_DB_PASSWORD='synthetic'
export KEYCLOAK_ADMIN='synthetic'
export KEYCLOAK_ADMIN_PASSWORD='synthetic'
export GRAFANA_ADMIN_USER='synthetic'
export GRAFANA_ADMIN_PASSWORD='synthetic'
export SANDBOX_TLS_DIR='/tmp/synthetic-tls'
export SANDBOX_ACME_DIR='/tmp/synthetic-acme'

docker compose -f infra/docker/sandbox/docker-compose.yml config --format json \
  | node scripts/check-sandbox-compose.cjs
