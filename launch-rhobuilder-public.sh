#!/bin/bash
# Public multi-user mode: OAuth control plane fronting one isolated DSH instance per user.
# This is the only supported entry point for the public environment. Local/private launches
# use ./launch-rhobuilder.sh or tools/launch_dsh.py.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
CONFIG=${RHOBUILDER_PUBLIC_CONFIG:-/etc/rhobuilder/public.json}
CHECK_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)
      [[ $# -ge 2 ]] || { echo "launch-rhobuilder-public: --config needs a path" >&2; exit 2; }
      CONFIG=$2
      shift 2
      ;;
    --check)
      CHECK_ONLY=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./launch-rhobuilder-public.sh [--config /etc/rhobuilder/public.json] [--check]

Runs the public-hosting control plane in the foreground. It requires a public HTTPS URL,
OAuth client config, a 0600 session secret, and the rhobuilder-public systemd instance
helper. Use --check to validate config and secret file modes without starting.
EOF
      exit 0
      ;;
    *)
      echo "launch-rhobuilder-public: unknown argument $1" >&2
      exit 2
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "launch-rhobuilder-public: node 24+ is required" >&2
  exit 2
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  echo "launch-rhobuilder-public: node 24+ is required (found $(node -v))" >&2
  exit 2
fi
if [[ ! -f "$CONFIG" ]]; then
  echo "launch-rhobuilder-public: config not found: $CONFIG" >&2
  exit 2
fi

node "$ROOT/deploy/public-hosting/src/launch-check.mjs" --config "$CONFIG"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  exit 0
fi

exec node "$ROOT/deploy/public-hosting/src/server.mjs" --config "$CONFIG"
