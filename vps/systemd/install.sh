#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run as root: sudo bash systemd/install.sh" >&2
  exit 1
fi

NODE_BIN="$(command -v node || true)"
if [[ -z "${NODE_BIN}" ]]; then
  echo "Node.js 22+ is required. Install Node.js 22+ first." >&2
  exit 1
fi

NODE_MAJOR="$("${NODE_BIN}" -p 'process.versions.node.split(".")[0]')"
if [[ "${NODE_MAJOR}" -lt 22 ]]; then
  echo "Node.js 22+ is required (found $("${NODE_BIN}" -v))." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VPS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

id -u badgefarmer >/dev/null 2>&1 || useradd --system --home-dir /opt/badgefarmer --shell /usr/sbin/nologin badgefarmer

mkdir -p /opt/badgefarmer /var/lib/badgefarmer
cp "${VPS_DIR}/index.mjs" /opt/badgefarmer/index.mjs
if [[ ! -f /opt/badgefarmer/.env ]]; then
  cp "${VPS_DIR}/.env.example" /opt/badgefarmer/.env
  echo "Created /opt/badgefarmer/.env — edit it and set DISCORD_TOKEN before starting."
fi

chown -R badgefarmer:badgefarmer /opt/badgefarmer /var/lib/badgefarmer
chmod 600 /opt/badgefarmer/.env

sed "s|/usr/bin/node|${NODE_BIN}|g" "${SCRIPT_DIR}/badgefarmer.service" > /etc/systemd/system/badgefarmer.service
systemctl daemon-reload
systemctl enable badgefarmer.service

echo ""
echo "Installed badgefarmer.service."
echo "Next steps:"
echo "  1. sudo nano /opt/badgefarmer/.env"
echo "  2. sudo systemctl start badgefarmer"
echo "  3. sudo journalctl -u badgefarmer -f"
