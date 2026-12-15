#!/usr/bin/env bash
# Kasse auf den neuesten Stand bringen: neuen Code holen und neu installieren. Daten bleiben erhalten.
#   sudo ./pi/update.sh
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo "Bitte mit sudo starten: sudo $0"; exit 1; fi
SRC="$(cd "$(dirname "$0")/.." && pwd)"
# Aus /opt gestartet (ohne Git)? Dann den heruntergeladenen Ordner suchen, damit wirklich neuer Code geholt wird.
if [ ! -d "$SRC/.git" ]; then
  for c in "$(getent passwd "${SUDO_USER:-root}" | cut -d: -f6)/sumup-kasse" /home/*/sumup-kasse /root/sumup-kasse; do
    if [ -d "$c/.git" ]; then echo "==> Verwende $c"; exec "$c/pi/update.sh" "$@"; fi
  done
  echo "!! Kein Git-Ordner gefunden – es wird KEIN neuer Code geholt."
  echo "   Einmalig herunterladen:  git clone https://github.com/felixff28/sumup-kasse.git ~/sumup-kasse"
  echo "   danach:                  sudo ~/sumup-kasse/pi/update.sh"
  exit 1
fi
if [ -d "$SRC/.git" ]; then
  echo "==> Neuen Code holen"
  sudo -u "$(stat -c %U "$SRC")" git -C "$SRC" pull --ff-only
fi
echo "==> Sicherung vor dem Update"
sudo -u kasse DATA_DIR=/var/lib/sumup-kasse /opt/sumup-kasse/pi/backup.sh force || true
PORT=$(grep -E '^PORT=' /etc/sumup-kasse.env 2>/dev/null | cut -d= -f2)
exec "$SRC/pi/install.sh" --port "${PORT:-3000}"
