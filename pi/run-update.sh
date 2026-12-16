#!/usr/bin/env bash
# Läuft als eigener Dienst (sumup-kasse-update), außerhalb der Abschirmung der Kasse.
DATA=/var/lib/sumup-kasse
LOG="$DATA/update.log"
log() { echo "$(date '+%d.%m. %H:%M:%S') $*" >> "$LOG"; }
: > "$LOG"; chown kasse:kasse "$LOG" 2>/dev/null || true
SRC="$(cat /etc/sumup-kasse.src 2>/dev/null || true)"
if [ -z "$SRC" ] || [ ! -d "$SRC/.git" ]; then
  for c in /home/*/sumup-kasse /root/sumup-kasse; do [ -d "$c/.git" ] && SRC="$c" && break; done
fi
if [ -z "$SRC" ] || [ ! -d "$SRC/.git" ]; then
  log "FEHLER: Download-Ordner nicht gefunden. Einmalig per ssh: git clone https://github.com/felixff28/sumup-kasse.git ~/sumup-kasse && sudo ~/sumup-kasse/pi/update.sh"
  log "ENDE fehler"; exit 1
fi
log "START Update aus $SRC"
if "$SRC/pi/update.sh" >> "$LOG" 2>&1; then log "ENDE ok"; else log "ENDE fehler"; fi
chown kasse:kasse "$LOG" 2>/dev/null || true
