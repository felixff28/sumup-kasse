#!/usr/bin/env bash
# Sichert die Kassendaten (db.json) nach $DATA_DIR/backups, nur wenn sich etwas geändert hat.
# Mit „force“ wird immer gesichert. Behält die neuesten 300 Sicherungen.
# Steckt ein USB-Stick mit einem Ordner „KASSE-BACKUP“ (unter /media), wird zusätzlich dorthin kopiert.
set -euo pipefail
DATA="${DATA_DIR:-/var/lib/sumup-kasse}"
DB="$DATA/db.json"
DIR="$DATA/backups"
[ -f "$DB" ] || exit 0
mkdir -p "$DIR"
LAST=$(ls -1t "$DIR"/db-*.json 2>/dev/null | head -1 || true)
if [ "${1:-}" != "force" ] && [ -n "$LAST" ] && cmp -s "$DB" "$LAST"; then exit 0; fi
TARGET="$DIR/db-$(date +%Y-%m-%d_%H%M%S).json"
cp "$DB" "$TARGET"
ls -1t "$DIR"/db-*.json | tail -n +301 | xargs -r rm -f
for usb in /media/*/*/KASSE-BACKUP /media/*/KASSE-BACKUP; do
  [ -d "$usb" ] && [ -w "$usb" ] && cp "$TARGET" "$usb/" 2>/dev/null || true
done
echo "Gesichert: $TARGET"
