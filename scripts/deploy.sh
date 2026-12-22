#!/usr/bin/env bash
# ─── Khatavani EC2 Deploy Script ──────────────────────────────────────────────
# Called by the CI workflow (docker-build.yml) after the Docker image is pushed
# to ECR. Runs on the EC2 instance via SSH (appleboy/ssh-action).
#
# Required environment variables (injected by CI):
#   ECR_REGISTRY  — ECR registry URL (e.g. 123456789.dkr.ecr.ap-south-1.amazonaws.com)
#   IMAGE_TAG     — Git commit SHA used as the image tag
#   AWS_REGION    — AWS region (ap-south-1)
#   DOMAIN        — Domain name used in the Nginx SSL config
#   STAGE_NAME    — Deployment stage: dev or prod
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

case "${STAGE_NAME:-}" in
  dev|prod) ;;
  *) echo "[ERROR] STAGE_NAME must be dev or prod."; exit 1 ;;
esac

if [[ -z "${DOMAIN:-}" || ! "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "[ERROR] DOMAIN must be a valid hostname."
  exit 1
fi

for required_var in ECR_REGISTRY IMAGE_TAG AWS_REGION; do
  if [[ -z "${!required_var:-}" ]]; then
    echo "[ERROR] ${required_var} is required."
    exit 1
  fi
done

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Deploy started — image tag: ${IMAGE_TAG}, stage: ${STAGE_NAME}"

# ─── Step 1: Move to the deployment directory ─────────────────────────────────
cd /opt/khatavani
umask 077
STAGE_ENV_FILE="/opt/khatavani/.env.${STAGE_NAME}"
COMPOSE_FILE="infra/docker/docker-compose.prod.yml"
NGINX_TEMPLATE="infra/docker/nginx/conf.d/khatavani.conf.template"
NGINX_CONFIG="infra/docker/nginx/conf.d/khatavani.conf"
export STAGE_ENV_FILE STAGE_NAME
if [[ "${STAGE_NAME}" == "dev" ]]; then
  export KEYCLOAK_DATA_VOLUME="khatavani_dev_keycloak_data"
  export POWERSYNC_DATA_VOLUME="khatavani_dev_powersync_data"
  export GRAFANA_DATA_VOLUME="khatavani_dev_grafana_data"
else
  export KEYCLOAK_DATA_VOLUME="khatavani_keycloak_data"
  export POWERSYNC_DATA_VOLUME="khatavani_powersync_data"
  export GRAFANA_DATA_VOLUME="khatavani_grafana_data"
fi

# ─── Step 2: Fetch stage-specific SSM parameters ──────────────────────────────
# Pulls only runtime configuration under /khatavani/{STAGE_NAME}/runtime/.
# Parameter names must end with the environment variable name to expose.
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Fetching SSM parameters for stage: ${STAGE_NAME}..."

aws ssm get-parameters-by-path \
    --with-decryption \
    --recursive \
    --path "/khatavani/${STAGE_NAME}/runtime/" \
    --region "${AWS_REGION}" \
    --query "Parameters[*].{Name:Name,Value:Value}" \
    --output json \
  | python3 scripts/ssm-to-compose-env.py > "${STAGE_ENV_FILE}"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Stage environment file written."

# ─── Step 3: Log in to ECR ────────────────────────────────────────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Logging in to ECR..."
aws ecr get-login-password --region "${AWS_REGION}" \
  | docker login --username AWS --password-stdin "${ECR_REGISTRY}"

# ─── Step 4: Pull the new API image ───────────────────────────────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Pulling image ${ECR_REGISTRY}/khatavani-api:${IMAGE_TAG}..."
docker pull "${ECR_REGISTRY}/khatavani-api:${IMAGE_TAG}"

# ─── Step 5: Export KHATAVANI_API_IMAGE for docker compose ────────────────────
export KHATAVANI_API_IMAGE="${ECR_REGISTRY}/khatavani-api:${IMAGE_TAG}"

# ─── Step 6: Materialise Nginx config (substitute ${DOMAIN}) ──────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Generating Nginx config for domain: ${DOMAIN}..."
envsubst '${DOMAIN}' \
  < "${NGINX_TEMPLATE}" \
  > "${NGINX_CONFIG}"

# ─── Step 7: Apply database migrations before switching the active stage ───────
# The production API image includes the Prisma CLI and committed migration files.
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Applying database migrations..."
docker compose \
  --project-name khatavani \
  --file "${COMPOSE_FILE}" \
  --env-file "${STAGE_ENV_FILE}" \
  run --rm --no-deps api \
  node node_modules/prisma/build/index.js migrate deploy --schema services/api/prisma/schema.prisma

# ─── Step 8: Replace the active stage on the shared EC2 ───────────────────────
# Use the same Compose project so switching stages cannot leave both running.
# Stage-specific volumes preserve each environment's data; volumes are not
# removed when the previous stage is stopped.
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Starting ${STAGE_NAME} runtime..."
docker compose \
  --project-name khatavani \
  --file "${COMPOSE_FILE}" \
  --env-file "${STAGE_ENV_FILE}" \
  up -d --force-recreate --remove-orphans

# ─── Step 9: Health check ─────────────────────────────────────────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Waiting for api health..."
healthy=false
for attempt in {1..36}; do
  if docker compose \
    --project-name khatavani \
    --file "${COMPOSE_FILE}" \
    --env-file "${STAGE_ENV_FILE}" \
    exec -T api wget -qO- http://127.0.0.1:3000/api/v1/health >/dev/null 2>&1; then
    healthy=true
    break
  fi
  sleep 10
done

if [[ "${healthy}" != "true" ]]; then
  docker compose \
    --project-name khatavani \
    --file "${COMPOSE_FILE}" \
    --env-file "${STAGE_ENV_FILE}" \
    ps
  echo "[ERROR] Health check failed for ${STAGE_NAME}."
  exit 1
fi
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Health check passed."

# ─── Step 10: Prune Docker images older than 24 h ─────────────────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Pruning stale Docker images..."
docker system prune -f --filter "until=24h"

# ─── Step 11: Record the deployed SHA in SSM ──────────────────────────────────
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Recording deploy SHA in SSM..."
aws ssm put-parameter \
  --name "/khatavani/${STAGE_NAME}/deploys/last-sha" \
  --value "${IMAGE_TAG}" \
  --type String \
  --overwrite \
  --region "${AWS_REGION}"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Deploy complete: ${IMAGE_TAG}"
