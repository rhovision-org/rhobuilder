#!/usr/bin/env bash
# Start a local, single-user rhobuilder studio on this machine. This command is
# foreground-only and unprivileged; public servers use deploy-public.sh instead.
set -euo pipefail
ulimit -c 0 2>/dev/null || true

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'USAGE'
Usage: ./launch-local.sh [launcher options]

Runs the rhobuilder studio on this machine with a loopback launch URL. It is the
single local entry point for both source checkouts and packaged installs. Launcher
options such as --check, --print-config, --dry-run, --dsh-home, --work-mode and
--headless are forwarded to tools/launch_dsh.py.

Server-only options (--hosted, --environment public/private-hosted, --public-url,
--trusted-host, TLS options and non-loopback --host) are refused here.
  public server deployment: sudo ./deploy-public.sh
  private single-user server: see docs/src/hosting.md
USAGE
}

forward=()
while [[ $# -gt 0 ]]; do
  arg=$1
  case "$arg" in
    -h|--help)
      usage
      exit 0
      ;;
    --hosted|--hosted=*)
      echo "launch-local: --hosted is a server deployment option; use docs/src/hosting.md for private-hosted mode or ./deploy-public.sh for a public server" >&2
      exit 2
      ;;
    --environment)
      [[ $# -ge 2 ]] || { echo "launch-local: --environment needs a value" >&2; exit 2; }
      if [[ "$2" != "local" ]]; then
        echo "launch-local: only --environment local is allowed; use ./deploy-public.sh for a public server" >&2
        exit 2
      fi
      shift 2
      ;;
    --environment=*)
      value=${arg#--environment=}
      if [[ "$value" != "local" ]]; then
        echo "launch-local: only --environment local is allowed; use ./deploy-public.sh for a public server" >&2
        exit 2
      fi
      shift
      ;;
    --host)
      [[ $# -ge 2 ]] || { echo "launch-local: --host needs an address" >&2; exit 2; }
      case "$2" in
        127.0.0.1|localhost|::1|'[::1]') ;;
        *)
          echo "launch-local: --host must be loopback; use ./deploy-public.sh for a public server" >&2
          exit 2
          ;;
      esac
      forward+=("$1" "$2")
      shift 2
      ;;
    --host=*)
      value=${arg#--host=}
      case "$value" in
        127.0.0.1|localhost|::1|'[::1]') ;;
        *)
          echo "launch-local: --host must be loopback; use ./deploy-public.sh for a public server" >&2
          exit 2
          ;;
      esac
      forward+=("$arg")
      shift
      ;;
    --public-url|--public-url=*|--trusted-host|--trusted-host=*|--tls-cert|--tls-cert=*|--tls-key|--tls-key=*)
      echo "launch-local: $arg is a server deployment option; use ./deploy-public.sh for a public server" >&2
      exit 2
      ;;
    *)
      forward+=("$arg")
      shift
      ;;
  esac
done

cd "$root"
export RHOBUILDER_ENVIRONMENT=local
if [[ -x "$root/bin/rhobuilder" && -f "$root/tools/launch_dsh.py" && -d "$root/registry" ]]; then
  export RHOBUILDER_REGISTRY="${RHOBUILDER_REGISTRY:-$root/registry}"
  export RHOBUILDER_TEMPLATES="${RHOBUILDER_TEMPLATES:-$root/templates/dapp}"
  exec python3 "$root/tools/launch_dsh.py" --root "$root" --rhobuilder "$root/bin/rhobuilder" "${forward[@]}"
fi
exec python3 "$root/tools/launch_dsh.py" --root "$root" "${forward[@]}"
