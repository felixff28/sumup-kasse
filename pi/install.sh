#!/usr/bin/env bash
# SumUp-Kasse auf dem Raspberry Pi installieren (Raspberry Pi OS Bookworm/Trixie, 64 oder 32 Bit)
#
#   sudo ./pi/install.sh                              Kasse installieren bzw. aktualisieren
#   sudo ./pi/install.sh --hotspot "Kasse" "geheim123"  zusätzlich eigenes WLAN (Pi = 10.42.0.1)
#   sudo ./pi/install.sh --port 8080                  anderer Port (Standard 3000)
#
# Danach läuft die Kasse als Dienst „sumup-kasse“ und startet bei jedem Einschalten von selbst.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Bitte mit sudo starten: sudo $0 $*"; exit 1; fi

SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/sumup-kasse
DATA=/var/lib/sumup-kasse
ENVF=/etc/sumup-kasse.env
PORT=3000
HOTSPOT_SSID=""
HOTSPOT_PASS=""

while [ $# -gt 0 ]; do
  case "$1" in
    --hotspot) HOTSPOT_SSID="${2:-}"; HOTSPOT_PASS="${3:-}"; shift 3 || true ;;
    --port) PORT="${2:-3000}"; shift 2 ;;
    *) echo "Unbekannte Option: $1"; exit 1 ;;
  esac
done

echo "==> Pakete installieren (Node.js, rsync, fake-hwclock)"
apt-get update -qq
apt-get install -y -qq nodejs rsync fake-hwclock >/dev/null
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Node.js $NODE_MAJOR ist zu alt (mindestens 18 nötig). Bitte Raspberry Pi OS Bookworm oder neuer verwenden."
  exit 1
fi
echo "    Node.js $(node -v)"

echo "==> Benutzer und Ordner"
id kasse >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin kasse
mkdir -p "$APP" "$DATA/backups"
rsync -a --delete --exclude .git --exclude android --exclude data --exclude .env --exclude node_modules "$SRC/" "$APP/"
chmod +x "$APP/pi/"*.sh
chown -R root:root "$APP"
# Version und Download-Ordner merken (für „Update per Knopf“ und die Statusanzeige)
if [ -d "$SRC/.git" ]; then
  OWNER=$(stat -c %U "$SRC")
  COMMIT=$(sudo -u "$OWNER" git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo "?")
  CDATE=$(sudo -u "$OWNER" git -C "$SRC" log -1 --format=%cI 2>/dev/null || echo "")
  REPO=$(sudo -u "$OWNER" git -C "$SRC" remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]##; s#\.git$##' || echo "")
  echo "$SRC" > /etc/sumup-kasse.src
else
  COMMIT="?"; CDATE=""; REPO=""
fi
printf '{"commit":"%s","date":"%s","repo":"%s","installedAt":"%s"}\n' "$COMMIT" "$CDATE" "$REPO" "$(date -Iseconds)" > "$APP/VERSION"
# Vorhandene Daten aus einem Testlauf im Projektordner übernehmen
if [ -f "$SRC/data/db.json" ] && [ ! -f "$DATA/db.json" ]; then
  cp "$SRC/data/db.json" "$DATA/db.json"; echo "    Vorhandene Daten aus $SRC/data übernommen"
fi
chown -R kasse:kasse "$DATA"
chmod 750 "$DATA"

echo "==> Konfiguration $ENVF"
if [ ! -f "$ENVF" ]; then
  cp "$SRC/.env.example" "$ENVF"
  echo "    neu angelegt – SumUp-Daten und POS_PIN bitte dort eintragen"
fi
setval() { # Schlüssel in der .env setzen oder ergänzen
  if grep -qE "^#?\s*$1=" "$ENVF"; then sed -i -E "s|^#?\s*$1=.*|$1=$2|" "$ENVF"; else echo "$1=$2" >> "$ENVF"; fi
}
setval DATA_DIR "$DATA"
setval PORT "$PORT"
setval TIME_FROM_CLIENTS 1
chown root:kasse "$ENVF"
chmod 640 "$ENVF"

echo "==> Uhrzeit: Pi ohne Internet übernimmt die Uhrzeit vom Kassengerät"
cat > /etc/sudoers.d/sumup-kasse <<'SUDO'
kasse ALL=(root) NOPASSWD: /usr/bin/date -s *
kasse ALL=(root) NOPASSWD: /opt/sumup-kasse/pi/selfupdate.sh
kasse ALL=(root) NOPASSWD: /usr/bin/systemctl poweroff, /usr/bin/systemctl reboot
SUDO
# Temperatur/Unterspannung auslesen (vcgencmd) braucht die Gruppe video
usermod -aG video kasse 2>/dev/null || true
chmod 440 /etc/sudoers.d/sumup-kasse
visudo -cf /etc/sudoers.d/sumup-kasse >/dev/null

echo "==> Dienste einrichten"
cat > /etc/systemd/system/sumup-kasse.service <<UNIT
[Unit]
Description=SumUp-Kasse
After=network-online.target time-sync.target
Wants=network-online.target

[Service]
User=kasse
Group=kasse
WorkingDirectory=$APP
EnvironmentFile=$ENVF
ExecStart=/usr/bin/env node $APP/server.js
Restart=always
RestartSec=3
# sudo für das Stellen der Uhrzeit braucht neue Rechte
NoNewPrivileges=no
ProtectSystem=full
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/sumup-kasse-backup.service <<UNIT
[Unit]
Description=Sicherung der Kassendaten

[Service]
Type=oneshot
User=kasse
Environment=DATA_DIR=$DATA
ExecStart=$APP/pi/backup.sh
UNIT

cat > /etc/systemd/system/sumup-kasse-backup.timer <<UNIT
[Unit]
Description=Kassendaten alle 15 Minuten sichern

[Timer]
OnBootSec=2min
OnUnitActiveSec=15min
Persistent=true

[Install]
WantedBy=timers.target
UNIT

# USB-Stick mit Namen „KASSE“ (FAT32/exFAT) automatisch einbinden und beim Einstecken sofort sichern
mkdir -p /mnt/kasse-usb
KUID=$(id -u kasse); KGID=$(id -g kasse)
FSTAB_LINE="LABEL=KASSE /mnt/kasse-usb auto noauto,nofail,x-systemd.automount,x-systemd.idle-timeout=60,x-systemd.device-timeout=3s,uid=$KUID,gid=$KGID,umask=007,flush 0 0"
[ -f /etc/fstab.vor-kasse ] || cp /etc/fstab /etc/fstab.vor-kasse
grep -v '/mnt/kasse-usb' /etc/fstab > /etc/fstab.kasse-tmp || true
echo "$FSTAB_LINE" >> /etc/fstab.kasse-tmp
# nur übernehmen, wenn die neue fstab gültig ist – sonst bleibt die alte unverändert
if ! command -v findmnt >/dev/null || findmnt --verify --tab-file /etc/fstab.kasse-tmp >/dev/null 2>&1; then
  cat /etc/fstab.kasse-tmp > /etc/fstab
else
  echo "Hinweis: USB-Stick-Eintrag nicht übernommen (fstab-Prüfung fehlgeschlagen)"
fi
rm -f /etc/fstab.kasse-tmp
cat > /etc/udev/rules.d/99-kasse-usb.rules <<'RULE'
ACTION=="add", SUBSYSTEM=="block", ENV{ID_FS_LABEL}=="KASSE", TAG+="systemd", ENV{SYSTEMD_WANTS}+="sumup-kasse-backup.service"
RULE
udevadm control --reload-rules 2>/dev/null || true

systemctl daemon-reload
# nur die Automount-Einheit des Sticks starten (keine System-Ziele neu starten)
systemctl start "$(systemd-escape -p --suffix=automount /mnt/kasse-usb)" 2>/dev/null || true
systemctl enable --now sumup-kasse.service sumup-kasse-backup.timer >/dev/null
systemctl restart sumup-kasse.service

if [ -n "$HOTSPOT_SSID" ]; then
  echo "==> Eigenes WLAN „$HOTSPOT_SSID“"
  if ! command -v nmcli >/dev/null; then
    echo "    NetworkManager fehlt – Hotspot übersprungen (nur ab Raspberry Pi OS Bookworm)."
  elif [ "${#HOTSPOT_PASS}" -lt 8 ]; then
    echo "    WLAN-Passwort muss mindestens 8 Zeichen haben – Hotspot übersprungen."
  else
    echo "    Achtung: Ist der Pi gerade per WLAN verbunden (z. B. SSH), bricht diese Verbindung jetzt ab."
    nmcli connection delete Kasse-Hotspot >/dev/null 2>&1 || true
    nmcli connection add type wifi ifname wlan0 con-name Kasse-Hotspot autoconnect yes \
      connection.autoconnect-priority 100 ssid "$HOTSPOT_SSID" \
      802-11-wireless.mode ap 802-11-wireless.band bg \
      ipv4.method shared ipv4.addresses 10.42.0.1/24 \
      wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$HOTSPOT_PASS" >/dev/null
    nmcli connection up Kasse-Hotspot >/dev/null || echo "    Hotspot konnte nicht gestartet werden (siehe: nmcli connection show)"
  fi
fi

sleep 2
echo
if systemctl is-active --quiet sumup-kasse; then
  echo "Fertig – die Kasse läuft."
else
  echo "Der Dienst läuft nicht. Fehler anzeigen: journalctl -u sumup-kasse -n 50"
  exit 1
fi
echo
echo "Adressen (im selben Netz öffnen):"
for ip in $(hostname -I); do
  case "$ip" in *:*) continue ;; esac
  echo "  Kasse:  http://$ip:$PORT"
  echo "  Bar:    http://$ip:$PORT/#bar"
done
echo "  oder:   http://$(hostname).local:$PORT"
echo
echo "Einstellungen: sudo nano $ENVF   danach: sudo systemctl restart sumup-kasse"
echo "Protokoll:     journalctl -u sumup-kasse -f"
echo "Sicherungen:   $DATA/backups"
