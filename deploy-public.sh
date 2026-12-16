#!/bin/bash
# Deploy the public multi-user control plane on this server. This is an operator action,
# not a studio launcher: it installs systemd units and starts the control plane service.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
INSTALL_ROOT=/opt/rhobuilder
CONFIG=/etc/rhobuilder/public.json
MODE=deploy

usage() {
  cat <<'USAGE'
Usage: sudo ./deploy-public.sh [--check | --dry-run]

Deploys the public multi-user control plane on this server from the checkout at
/opt/rhobuilder using /etc/rhobuilder/public.json.

  (no option)  install/update the helper, sudoers and systemd units, validate the
               prepared config, enable and restart rhobuilder-public, then verify
               /healthz on its loopback listener.
  --check      validate the checkout, tools, config and secret-file permissions only.
  --dry-run    validate, then print the actions deployment would perform.

This command does not create the config, generate OAuth/session secrets, configure
the TLS reverse proxy or account moderation. Users sign in with GitHub or Google and get
their own isolated studio automatically; admin.mjs remains for moderation.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check)
      MODE=check
      shift
      ;;
    --dry-run)
      MODE=dry-run
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "deploy-public: unknown argument $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ "$MODE" == "deploy" && $EUID -ne 0 ]]; then
  echo "deploy-public: run as root (sudo ./deploy-public.sh)" >&2
  exit 1
fi

if [[ "$ROOT" != "$INSTALL_ROOT" ]]; then
  echo "deploy-public: checkout must be at $INSTALL_ROOT (found $ROOT); the installed systemd units use that path" >&2
  exit 1
fi

for tool in node systemctl; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "deploy-public: $tool is required" >&2
    exit 1
  fi
done

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  echo "deploy-public: node 24+ is required (found $(node -v))" >&2
  exit 1
fi

if [[ ! -f "$CONFIG" ]]; then
  echo "deploy-public: config not found: $CONFIG; prepare it from deploy/public-hosting/public.json.example first" >&2
  exit 1
fi

if ! node "$ROOT/deploy/public-hosting/src/launch-check.mjs" --config "$CONFIG"; then
  echo "deploy-public: config validation failed; no service changes were made" >&2
  exit 1
fi

if [[ "$MODE" == "check" ]]; then
  echo "deploy-public: preflight checks passed"
  exit 0
fi

if [[ "$MODE" == "dry-run" ]]; then
  cat <<EOF
deploy-public: dry run; no changes made
  would run $ROOT/deploy/public-hosting/install.sh
  would re-validate $CONFIG
  would run systemctl enable rhobuilder-public
  would run systemctl restart rhobuilder-public
  would wait for /healthz on the configured loopback listener
EOF
  exit 0
fi

"$ROOT/deploy/public-hosting/install.sh"

if ! node "$ROOT/deploy/public-hosting/src/launch-check.mjs" --config "$CONFIG"; then
  echo "deploy-public: config validation failed after install; rhobuilder-public was not started" >&2
  exit 1
fi

if ! node "$ROOT/deploy/public-hosting/migrate.mjs" --config "$CONFIG"; then
  echo "deploy-public: legacy account migration failed; rhobuilder-public was not restarted" >&2
  exit 1
fi

if ! systemctl enable rhobuilder-public; then
  echo "deploy-public: could not enable rhobuilder-public" >&2
  exit 1
fi
if ! systemctl restart rhobuilder-public; then
  echo "deploy-public: rhobuilder-public did not restart" >&2
  echo "deploy-public: inspect: systemctl status rhobuilder-public; journalctl -u rhobuilder-public -n 100" >&2
  exit 1
fi

if ! node "$ROOT/deploy/public-hosting/src/health-wait.mjs" --config "$CONFIG" --timeout-ms 20000; then
  echo "deploy-public: rhobuilder-public did not become healthy" >&2
  echo "deploy-public: inspect: systemctl status rhobuilder-public; journalctl -u rhobuilder-public -n 100" >&2
  exit 1
fi

cat <<'DONE'
rhobuilder-public is deployed and healthy.

Remaining operator steps, if not already done:
  1. Install the TLS reverse proxy from deploy/public-hosting/nginx.conf.example.
  2. Users sign in with GitHub or Google; accounts and isolated studios are created
     automatically. Use deploy/public-hosting/admin.mjs account ... for moderation.
DONE
