#!/usr/bin/env bash
# Startet das Kassen-Update als eigenen Systemdienst (läuft weiter, wenn die Kasse dabei neu startet).
# Wird von der Kasse per „sudo -n“ aufgerufen. Achtung: Die Kasse läuft abgeschirmt (kein Zugriff auf /home),
# deshalb wird hier nichts im Download-Ordner geprüft – das erledigt run-update.sh im eigenen Dienst.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "nur als root"; exit 1; }
if systemctl is-active --quiet sumup-kasse-update 2>/dev/null; then echo "läuft bereits"; exit 0; fi
systemctl reset-failed sumup-kasse-update 2>/dev/null || true
systemd-run --unit=sumup-kasse-update --collect --quiet /opt/sumup-kasse/pi/run-update.sh
echo "gestartet"
