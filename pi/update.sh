#!/usr/bin/env bash
# Kasse auf den neuesten Stand bringen: neuen Code holen und neu installieren. Daten bleiben erhalten.
#   sudo ./pi/update.sh
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo "Bitte mit sudo starten: sudo $0"; exit 1; fi
SRC="$(cd "$(dirname "$0")/.." && pwd)"
if [ -d "$SRC/.git" ]; then
  echo "==> Neuen Code holen"
  sudo -u "$(stat -c %U "$SRC")" git -C "$SRC" pull --ff-only
fi
echo "==> Sicherung vor dem Update"
sudo -u kasse DATA_DIR=/var/lib/sumup-kasse /opt/sumup-kasse/pi/backup.sh force || true
PORT=$(grep -E '^PORT=' /etc/sumup-kasse.env 2>/dev/null | cut -d= -f2)
exec "$SRC/pi/install.sh" --port "${PORT:-3000}"
