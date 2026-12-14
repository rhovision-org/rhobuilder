#!/bin/bash
# Validate public-hosting deployment artifacts with external tools plus launcher checks.
# Missing tools skip locally; set RHOBUILDER_REQUIRE_ARTIFACT_TOOLS=1 (or pass
# --require-tools) in CI so missing validators fail instead of silently passing.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
REQUIRE=${RHOBUILDER_REQUIRE_ARTIFACT_TOOLS:-0}
if [[ "${1:-}" == "--require-tools" ]]; then
  REQUIRE=1
fi
TMP=$(mktemp -d "${TMPDIR:-/tmp}/rhobuilder-public-artifacts-XXXXXX")
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

fail() { echo "check-artifacts: $*" >&2; exit 1; }

need_tool() {
  local tool=$1 purpose=$2
  if command -v "$tool" >/dev/null 2>&1; then
    return 0
  fi
  if [[ "$REQUIRE" == "1" ]]; then
    fail "missing required tool $tool for $purpose"
  fi
  echo "check-artifacts: skip $purpose ($tool not installed)"
  return 1
}

bash -n "$ROOT/launch-local.sh" \
  "$ROOT/deploy-public.sh" \
  "$ROOT/launch-rhobuilder-public.sh" \
  "$ROOT/deploy/public-hosting/run-control-plane.sh" \
  "$ROOT/deploy/public-hosting/install.sh" \
  "$ROOT/deploy/hosting/run.sh"

if need_tool shellcheck "shell script lint"; then
  shellcheck -S warning \
    "$ROOT/launch-local.sh" \
    "$ROOT/deploy-public.sh" \
    "$ROOT/launch-rhobuilder-public.sh" \
    "$ROOT/deploy/public-hosting/run-control-plane.sh" \
    "$ROOT/deploy/public-hosting/install.sh" \
    "$ROOT/deploy/hosting/run.sh"
fi

if need_tool visudo "sudoers syntax"; then
  visudo -cf "$ROOT/deploy/public-hosting/sudoers.example" >/dev/null
fi

if need_tool systemd-analyze "systemd unit verification"; then
  stage="$TMP/systemd"
  mkdir -p \
    "$stage/opt/rhobuilder/deploy/hosting" \
    "$stage/opt/rhobuilder/deploy/public-hosting" \
    "$stage/opt/rhobuilder/tools" \
    "$stage/opt/rhobuilder/docs/book" \
    "$stage/etc/rhobuilder/public-users" \
    "$stage/home/.dsh" \
    "$stage/home/rhobuilder-workspace" \
    "$stage/home/.rhobuilder" \
    "$stage/home/.npm" \
    "$stage/home/.cache"
  for exe in \
    "$stage/opt/rhobuilder/deploy/public-hosting/run-control-plane.sh" \
    "$stage/opt/rhobuilder/deploy/hosting/run.sh" \
    "$stage/opt/rhobuilder/tools/launch-rhobuilder.sh"; do
    printf '#!/bin/sh\nexit 0\n' >"$exe"
    chmod 0755 "$exe"
  done
  : >"$stage/etc/rhobuilder/public-users/testuser.env"
  render_unit() {
    local source=$1 target=$2
    sed \
      -e "s#/opt/rhobuilder#$stage/opt/rhobuilder#g" \
      -e "s#/etc/rhobuilder#$stage/etc/rhobuilder#g" \
      -e "s#%h#$stage/home#g" \
      -e "s#%i#testuser#g" \
      -e "s#^User=testuser#User=root#" \
      -e "s#^Group=testuser#Group=root#" \
      "$source" >"$target"
  }
  render_unit \
    "$ROOT/deploy/public-hosting/systemd/rhobuilder-public.service" \
    "$stage/rhobuilder-public.service"
  render_unit \
    "$ROOT/deploy/public-hosting/systemd/rhobuilder-public-instance@.service" \
    "$stage/rhobuilder-public-instance@testuser.service"
  if ! systemd-analyze verify --man=no \
    "$stage/rhobuilder-public.service" \
    "$stage/rhobuilder-public-instance@testuser.service" >"$TMP/systemd.out" 2>&1; then
    cat "$TMP/systemd.out" >&2
    fail "systemd-analyze verify failed"
  fi
fi

if need_tool nginx "nginx configuration syntax"; then
  site="$TMP/site.conf"
  sed \
    -e "s#/etc/letsencrypt/live/studio.example.com/fullchain.pem#$TMP/cert.pem#g" \
    -e "s#/etc/letsencrypt/live/studio.example.com/privkey.pem#$TMP/key.pem#g" \
    -e "s#listen 443 ssl http2;#listen 127.0.0.1:18443 ssl;#" \
    -e "s#listen 80;#listen 127.0.0.1:18080;#" \
    "$ROOT/deploy/public-hosting/nginx.conf.example" >"$site"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
    -subj "/CN=studio.example.com" \
    -keyout "$TMP/key.pem" -out "$TMP/cert.pem" >/dev/null 2>&1
  mkdir -p "$TMP/body" "$TMP/proxy" "$TMP/fastcgi" "$TMP/uwsgi" "$TMP/scgi"
  cat >"$TMP/nginx.conf" <<EOF
pid $TMP/nginx.pid;
error_log $TMP/error.log;
events {}
http {
  access_log off;
  client_body_temp_path $TMP/body;
  proxy_temp_path $TMP/proxy;
  fastcgi_temp_path $TMP/fastcgi;
  uwsgi_temp_path $TMP/uwsgi;
  scgi_temp_path $TMP/scgi;
  include $site;
}
EOF
  if ! nginx -t -p "$TMP" -c "$TMP/nginx.conf" >"$TMP/nginx.out" 2>&1; then
    cat "$TMP/nginx.out" >&2
    fail "nginx -t failed"
  fi
fi

# Internal runtime --check and error paths; operator deploy command help.
if ! bash "$ROOT/deploy-public.sh" --help | grep -q '^Usage:'; then
  fail "deploy-public --help did not print usage"
fi
if ! bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --help | grep -q '^Usage:'; then
  fail "control-plane runtime --help did not print usage"
fi
set +e
RHOBUILDER_PUBLIC_CONFIG="$TMP/missing.json" \
  bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --check >/dev/null 2>&1
status=$?
set -e
[[ $status -eq 2 ]] || fail "missing config should exit 2, got $status"

set +e
bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --bogus >/dev/null 2>&1
status=$?
set -e
[[ $status -eq 2 ]] || fail "unknown argument should exit 2, got $status"

write_config() {
  local config=$1 session=$2 client=$3 public_url=$4
  cat >"$config" <<EOF
{
  "publicUrl": "$public_url",
  "listen": "127.0.0.1:3090",
  "stateDir": "$TMP/state",
  "usersFile": "$TMP/users.json",
  "sessionSecretFile": "$session",
  "idleMinutes": 5,
  "oauth": {
    "github": {
      "clientId": "ci-client",
      "clientSecretFile": "$client"
    }
  },
  "instance": { "helper": ["/bin/true"] }
}
EOF
}

secret="$TMP/session-secret"
client_secret="$TMP/client-secret"
printf '%s' "s$(openssl rand -hex 24)" >"$secret"
printf '%s' "c$(openssl rand -hex 16)" >"$client_secret"
chmod 0600 "$secret" "$client_secret"
valid="$TMP/valid.json"
write_config "$valid" "$secret" "$client_secret" "https://studio.example.com"
bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --check --config "$valid" >/dev/null

chmod 0644 "$secret"
if bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --check --config "$valid" >"$TMP/bad.out" 2>&1; then
  fail "world-readable secret should fail --check"
fi
grep -q "0600" "$TMP/bad.out" || fail "world-readable secret failure did not name 0600"
chmod 0600 "$secret"

# The shipped example config must validate once its placeholder secret files exist.
python3 - "$ROOT/deploy/public-hosting/public.json.example" "$TMP/example.json" "$secret" "$client_secret" <<'PY'
import json
import sys
from pathlib import Path

source, target, session, client = sys.argv[1:]
data = json.loads(Path(source).read_text(encoding="utf-8"))
if "sessionSecret" in data:
    raise SystemExit("example config must not carry inline sessionSecret")
data["sessionSecretFile"] = session
for name, row in data.get("oauth", {}).items():
    if "clientSecret" in row:
        raise SystemExit(f"example config oauth.{name} must not carry inline clientSecret")
    row["clientSecretFile"] = client
Path(target).write_text(json.dumps(data), encoding="utf-8")
PY
bash "$ROOT/deploy/public-hosting/run-control-plane.sh" --check --config "$TMP/example.json" >/dev/null

echo "check-artifacts: ok"
