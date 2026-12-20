#!/usr/bin/env bash
# Add to crontab: 0 3 * * * /opt/khatavani/ssl-renew.sh >> /var/log/ssl-renew.log 2>&1
set -euo pipefail

COMPOSE_FILE="/opt/khatavani/docker-compose.prod.yml"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Starting SSL certificate renewal..."

# Attempt certificate renewal via Certbot
docker compose -f "$COMPOSE_FILE" run --rm certbot renew

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Certificate renewal complete. Reloading Nginx..."

# Reload Nginx to pick up any renewed certificates
docker compose -f "$COMPOSE_FILE" exec nginx nginx -s reload

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Nginx reloaded successfully."
