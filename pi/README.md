# Kasse auf dem Raspberry Pi

Der Pi ist der Server: Er speichert alle Verkäufe, Kassenstände und Inventuren. Kasse (Android-App oder Browser) und Bar-Tablet verbinden sich per WLAN mit ihm.

## Was du brauchst
- Raspberry Pi 4 oder 5 (ein Pi 3B+ reicht auch), Netzteil, microSD-Karte ab 16 GB
- Am Stand: Powerbank oder Steckdose für den Pi
- Optional: USB-Stick mit dem Namen **KASSE** (FAT32 oder exFAT) für zusätzliche Sicherungen

## 1. Raspberry Pi OS aufspielen
1. Am PC den **Raspberry Pi Imager** starten, **Raspberry Pi OS Lite (64-bit)** wählen.
2. Unter „Einstellungen bearbeiten“: Hostname `kasse`, Benutzer + Passwort, dein Heim-WLAN, **SSH aktivieren**.
3. Karte schreiben, in den Pi stecken, einschalten, ein paar Minuten warten.

## 2. Kasse auf den Pi bringen
Vom PC aus per SSH anmelden: `ssh <benutzer>@kasse.local`

**Variante A – mit Git** (das Repository ist privat, GitHub fragt nach Benutzername und einem
[Personal Access Token](https://github.com/settings/tokens) statt Passwort):
```bash
sudo apt install -y git
git clone https://github.com/felixff28/sumup-kasse.git
```
**Variante B – ZIP:** `sumup-kasse.zip` per USB-Stick oder `scp sumup-kasse.zip <benutzer>@kasse.local:` kopieren, dann
`unzip sumup-kasse.zip`.

## 3. Installieren
```bash
cd sumup-kasse
sudo ./pi/install.sh
```
Das Skript installiert Node.js, richtet die Kasse als Dienst ein (startet bei jedem Einschalten), sichert die Daten alle 15 Minuten und zeigt am Ende die Adresse an, z. B. `http://192.168.178.40:3000`.

Danach Einstellungen eintragen (PIN, SumUp-Schlüssel):
```bash
sudo nano /etc/sumup-kasse.env
sudo systemctl restart sumup-kasse
```
Für das Solo Lite über die Android-App braucht der Pi **keine** SumUp-Schlüssel – die Zahlung läuft auf dem Handy.
Empfohlen ist nur `POS_PIN=1234` (eigene Zahl), damit niemand Fremdes im WLAN kassieren kann.

## 4. Auf dem Fest: eigenes WLAN vom Pi
Auf einem Stadtfest gibt es meist kein verlässliches WLAN. Der Pi kann selbst eins aufspannen:
```bash
sudo ./pi/install.sh --hotspot "Cocktailstand" "einLangesPasswort"
```
- WLAN-Name „Cocktailstand“, der Pi hat dann immer die Adresse **10.42.0.1**
- Kasse: `http://10.42.0.1:3000` · Bar-Tablet: `http://10.42.0.1:3000/#bar`
- In der **Android-App**: Einstellungen → Verbindung → `http://10.42.0.1:3000`
- Achtung: Danach ist der Pi nicht mehr in deinem Heim-WLAN. Per SSH erreichst du ihn, wenn dein Laptop mit „Cocktailstand“ verbunden ist: `ssh <benutzer>@10.42.0.1`
- Hotspot wieder abschalten: `sudo nmcli connection delete Kasse-Hotspot`

**Kartenzahlung mit Hotspot:** Das Handy mit der Kasse ist im Pi-WLAN (ohne Internet) und braucht für SumUp **mobile Daten**. Android nutzt die automatisch, wenn das WLAN kein Internet hat. Falls Android fragt „WLAN hat keinen Internetzugriff – verbunden bleiben?“, mit **Ja** antworten. Vorher einmal mit 1 € testen.

## Uhrzeit
Der Pi hat keine eingebaute Uhr. Ohne Internet würde er nach jedem Neustart mit einer falschen Uhrzeit starten. Deshalb übernimmt er die Uhrzeit automatisch vom Handy/Tablet, sobald die Kasse geöffnet wird (nur wenn sie mehr als 2 Minuten abweicht und der Pi keine Internetzeit hat).

## Sicherungen
- Automatisch alle 15 Minuten nach `/var/lib/sumup-kasse/backups/` (nur bei Änderungen, die neuesten 300)
- Zusätzlich auf einen USB-Stick mit dem Namen **KASSE** (am PC umbenennen, FAT32/exFAT): wird automatisch eingebunden, beim Einstecken sofort und danach alle 15 Minuten gesichert – Ordner `KASSE-BACKUP`, Datei `kasse-aktuell.json` ist immer der neueste Stand. Letzte USB-Sicherung: `cat /var/lib/sumup-kasse/usb-backup.txt`.
- Sicherung vom Pi holen (am PC): `scp -r <benutzer>@kasse.local:/var/lib/sumup-kasse/backups .`
- Sicherung zurückspielen:
  ```bash
  sudo systemctl stop sumup-kasse
  sudo cp /var/lib/sumup-kasse/backups/db-2026-…json /var/lib/sumup-kasse/db.json
  sudo chown kasse:kasse /var/lib/sumup-kasse/db.json
  sudo systemctl start sumup-kasse
  ```

## Aktualisieren
```bash
cd sumup-kasse
sudo ./pi/update.sh
```
Holt den neuen Stand (bei Git), sichert vorher die Daten und installiert neu. Daten und Einstellungen bleiben erhalten.

## Wenn etwas nicht geht
| Problem | Lösung |
|---|---|
| Seite lädt nicht | `systemctl status sumup-kasse` und `journalctl -u sumup-kasse -n 50` |
| Adresse vergessen | `hostname -I` auf dem Pi, oder `http://kasse.local:3000` |
| Pi startet neu, Daten weg? | Nein – Daten liegen in `/var/lib/sumup-kasse/db.json` |
| Ausschalten | `sudo shutdown -h now`, dann Strom ab (nicht einfach Stecker ziehen) |
