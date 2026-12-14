#!/bin/bash
# Compatibility shim for units installed before the public control-plane runtime moved.
# Not a supported operator command: public servers deploy with ./deploy-public.sh.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

for arg in "$@"; do
  if [[ "$arg" == "--help" || "$arg" == "-h" ]]; then
    cat <<'USAGE'
launch-rhobuilder-public.sh is a compatibility shim for previously installed units.
Use ./deploy-public.sh to deploy or validate a public server.
USAGE
    exit 0
  fi
done

exec "$ROOT/deploy/public-hosting/run-control-plane.sh" "$@"
