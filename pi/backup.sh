#!/usr/bin/env bash
# Sichert die Kassendaten (db.json) nach $DATA_DIR/backups, nur wenn sich etwas geändert hat.
# Mit „force“ wird immer gesichert. Behält die neuesten 300 Sicherungen.
# Zusätzlich auf einen USB-Stick mit dem Namen (Label) „KASSE“ – er wird automatisch unter
# /mnt/kasse-usb eingebunden (siehe install.sh). Alte Variante: Ordner „KASSE-BACKUP“ unter /media.
set -euo pipefail
DATA="${DATA_DIR:-/var/lib/sumup-kasse}"
DB="$DATA/db.json"
DIR="$DATA/backups"
USB_MNT="${USB_MNT:-/mnt/kasse-usb}"
STATUS="$DATA/usb-backup.txt"
[ -f "$DB" ] || exit 0
mkdir -p "$DIR"
FORCE="${1:-}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"

# 1) lokal (SD-Karte)
LAST=$(ls -1t "$DIR"/db-*.json 2>/dev/null | head -1 || true)
if [ "${1:-}" = "force" ] || [ -z "$LAST" ] || ! cmp -s "$DB" "$LAST"; then
  cp "$DB" "$DIR/db-$STAMP.json"
  ls -1t "$DIR"/db-*.json | tail -n +301 | xargs -r rm -f
  echo "Gesichert: $DIR/db-$STAMP.json"
fi

# 2) USB-Stick – auch wenn sich lokal nichts geändert hat (frisch eingesteckter Stick bekommt den aktuellen Stand)
usb_copy() {
  local dir="$1"
  mkdir -p "$dir" 2>/dev/null || return 1
  [ -w "$dir" ] || return 1
  if [ "$FORCE" != "force" ] && cmp -s "$DB" "$dir/kasse-aktuell.json" 2>/dev/null; then return 0; fi
  cp "$DB" "$dir/db-$STAMP.json.tmp" && mv "$dir/db-$STAMP.json.tmp" "$dir/db-$STAMP.json" || return 1
  cp "$DB" "$dir/kasse-aktuell.json.tmp" && mv "$dir/kasse-aktuell.json.tmp" "$dir/kasse-aktuell.json" || return 1
  ls -1t "$dir"/db-*.json 2>/dev/null | tail -n +201 | xargs -r rm -f
  sync -f "$dir/kasse-aktuell.json" 2>/dev/null || sync
  echo "USB-Sicherung: $dir"
  echo "$(date -Iseconds) ok $dir" > "$STATUS" 2>/dev/null || true
}
# Zugriff löst das automatische Einbinden aus; ohne Stick bricht timeout nach wenigen Sekunden ab
if timeout 8 test -d "$USB_MNT/." 2>/dev/null && timeout 8 mountpoint -q "$USB_MNT" 2>/dev/null; then
  usb_copy "$USB_MNT/KASSE-BACKUP" || echo "$(date -Iseconds) fehler $USB_MNT (Stick schreibgeschützt oder voll?)" > "$STATUS" 2>/dev/null || true
fi
for usb in /media/*/*/KASSE-BACKUP /media/*/KASSE-BACKUP; do
  [ -d "$usb" ] && usb_copy "$usb" || true
done
exit 0
