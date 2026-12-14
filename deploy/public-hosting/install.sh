#!/bin/bash
# Install the public control plane on a systemd VPS. Run as root from the checkout.
# It does not create OAuth secrets or a public config; see README.md for those steps.
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "install.sh: run as root" >&2
  exit 1
fi
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)

id -u rhobuilder-public >/dev/null 2>&1 || \
  useradd --system --home-dir /var/lib/rhobuilder-public --shell /usr/sbin/nologin rhobuilder-public

install -d -m 0750 -o root -g rhobuilder-public /etc/rhobuilder
install -d -m 0700 -o root -g root /etc/rhobuilder/public-users
install -d -m 0750 -o rhobuilder-public -g rhobuilder-public /var/lib/rhobuilder-public

install -m 0755 -o root -g root "$ROOT/deploy/public-hosting/instancectl.py" /usr/local/libexec/rhobuilder-instancectl
install -m 0440 -o root -g root "$ROOT/deploy/public-hosting/sudoers.example" /etc/sudoers.d/rhobuilder-public
visudo -cf /etc/sudoers.d/rhobuilder-public

install -m 0644 -o root -g root "$ROOT/deploy/public-hosting/systemd/rhobuilder-public.service" /etc/systemd/system/rhobuilder-public.service
install -m 0644 -o root -g root "$ROOT/deploy/public-hosting/systemd/rhobuilder-public-instance@.service" /etc/systemd/system/rhobuilder-public-instance@.service
systemctl daemon-reload

cat <<'EOF'
Installed units and helper.

Next:
  1. Copy public.json.example to /etc/rhobuilder/public.json and set your public URL,
     OAuth client ids and secret-file paths.
  2. Write /etc/rhobuilder/public-session-secret and the OAuth client secrets with
     mode 0600 (openssl rand -hex 32).
  3. Configure nginx/Caddy from nginx.conf.example with TLS for the same host.
  4. systemctl enable --now rhobuilder-public
  5. Provision users with:
       node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json \
         user add <id> --email <email> --provider github --create-user
EOF
