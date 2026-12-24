#!/usr/bin/env bash
set -euo pipefail

case "${STAGE_NAME:-}" in
  sandbox)
    echo "[ERROR] Sandbox deployment is not wired to this script." >&2
    ;;
  dev|prod)
    echo "[ERROR] ${STAGE_NAME} deployment is a placeholder and is not enabled." >&2
    ;;
  *)
    echo "[ERROR] STAGE_NAME must be sandbox, dev, or prod." >&2
    ;;
esac
exit 1
