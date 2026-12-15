#!/usr/bin/env bash
# Startet das Kassen-Update als eigenen Systemdienst (läuft weiter, wenn die Kasse dabei neu startet).
# Wird von der Kasse per „sudo -n“ aufgerufen (sudoers-Regel vom Installer), nur als root ausführbar.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "nur als root"; exit 1; }
SRC="$(cat /etc/sumup-kasse.src 2>/dev/null || true)"
DATA="${DATA_DIR:-/var/lib/sumup-kasse}"
LOG="$DATA/update.log"
if [ -z "$SRC" ] || [ ! -d "$SRC/.git" ]; then
  echo "$(date '+%d.%m. %H:%M') FEHLER: Download-Ordner (Git) nicht gefunden. Einmalig: git clone … ~/sumup-kasse && sudo ~/sumup-kasse/pi/update.sh" > "$LOG"
  chown kasse:kasse "$LOG" 2>/dev/null || true
  exit 2
fi
if systemctl is-active --quiet sumup-kasse-update 2>/dev/null; then echo "läuft bereits"; exit 0; fi
systemctl reset-failed sumup-kasse-update 2>/dev/null || true
echo "$(date '+%d.%m. %H:%M:%S') START Update aus $SRC" > "$LOG"
chown kasse:kasse "$LOG" 2>/dev/null || true
systemd-run --unit=sumup-kasse-update --collect --quiet /bin/bash -c \
  "'$SRC/pi/update.sh' >> '$LOG' 2>&1 && echo \"\$(date '+%d.%m. %H:%M:%S') ENDE ok\" >> '$LOG' || echo \"\$(date '+%d.%m. %H:%M:%S') ENDE fehler\" >> '$LOG'; chown kasse:kasse '$LOG'"
echo "gestartet"
