#!/bin/bash
# Internal public-hosting runtime: validate the prepared config and run the control plane.
# Invoked by rhobuilder-public.service and the deploy-public.sh health path, not by operators.
set -euo pipefail
ulimit -c 0 2>/dev/null || true

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
CONFIG=${RHOBUILDER_PUBLIC_CONFIG:-/etc/rhobuilder/public.json}
CHECK_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)
      [[ $# -ge 2 ]] || { echo "run-control-plane: --config needs a path" >&2; exit 2; }
      CONFIG=$2
      shift 2
      ;;
    --check)
      CHECK_ONLY=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: deploy/public-hosting/run-control-plane.sh [--config /etc/rhobuilder/public.json] [--check]

Internal foreground runtime for the public-hosting control plane. Operators deploy with
./deploy-public.sh; this script is invoked by rhobuilder-public.service.
USAGE
      exit 0
      ;;
    *)
      echo "run-control-plane: unknown argument $1" >&2
      exit 2
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "run-control-plane: node 24+ is required" >&2
  exit 2
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  echo "run-control-plane: node 24+ is required (found $(node -v))" >&2
  exit 2
fi
if [[ ! -f "$CONFIG" ]]; then
  echo "run-control-plane: config not found: $CONFIG" >&2
  exit 2
fi

node "$ROOT/deploy/public-hosting/src/launch-check.mjs" --config "$CONFIG"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  exit 0
fi

exec node "$ROOT/deploy/public-hosting/src/server.mjs" --config "$CONFIG"
