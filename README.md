# SumUp-Kasse

Web-Kasse (läuft im Browser auf Tablet, Handy oder PC) mit SumUp-Kartenzahlung. Keine externen Pakete – nur Node.js ≥ 20.

Zwei Wege, umschaltbar in den Einstellungen:

| | **Solo Lite** (Standard) | **Solo** |
|---|---|---|
| Verbindung | Bluetooth zur SumUp-App | WLAN/Mobilfunk |
| Ablauf | Kasse öffnet die SumUp-App mit dem Betrag (Payment Switch), App springt nach der Zahlung zurück | Kasse schickt den Betrag über die Cloud API direkt ans Terminal |
| Kasse läuft auf | demselben Handy/Tablet wie die SumUp-App | beliebigem Gerät |
| Nötig | Affiliate-Key + App-ID (API-Schlüssel optional zur Gegenprüfung) | API-Schlüssel, Händlercode, Affiliate-Key + App-ID |

## Funktionen
- Artikel-Kacheln mit Kategorien, freier Betrag per Ziffernblock
- Barzahlung mit Rückgeldrechner
- Kartenzahlung: Betrag wird an das Solo gesendet, Status live verfolgt, Abbruch möglich
- Beleg (druckbar, 80-mm-Bonformat) mit MwSt-Ausweis 19 % / 7 % / 0 %
- **Ohne Mehrwertsteuer (Standard):** für Kleinunternehmer nach § 19 UStG o. Ä. – keine MwSt-Angaben, Hinweis auf dem Beleg (anpassbar). In den Einstellungen abschaltbar, dann 19 %/7 %/0 % je Artikel.
- **Bar-Display:** Tablet an der Bar öffnet `http://<server>:3000/#bar` (früher `#kueche`, geht weiterhin). Jedes Stück eines Küchen-Artikels erscheint als eigene Karte (Abholnummer, „Teil x von y“, Wartezeit mit Farbe ab 5/10 Min, Notiz) mit eigenem „Fertig“, Oben Reiter „Offen“ und „Fertig“ (dort Zurückholen). Ton und Bildschirm-wach per „Ton an“. Welche Artikel in die Küche gehen, steht pro Artikel („Geht an die Küche“, Standard: Kategorie Speisen). An der Kasse: optionale Notiz für die Küche und große Abholnummer nach dem Bezahlen.
- **Pfand:** Einheitlich 2,00 € Pfand (in den Einstellungen änderbar, weitere Pfandarten möglich). Artikel mit Pfand buchen es automatisch mit (gleicher MwSt-Satz wie das Getränk). Pfandrückgabe zählt zurückgegebene Becher/Flaschen als Minusposition; mit Einkauf verrechnet oder bar ausgezahlt (geht in den Kassenstand ein). Tagesbericht zeigt Pfand eingenommen/erstattet.
- **Event-Bericht:** Umsatz → „Event“: Zeitraum wählen (z. B. alle Festtage) → Umsatz je Tag mit stärkster Stunde, Bar/Karte, Becher & Pfand, alle Artikel, Kassenabschlüsse mit Differenzen; CSV-Export und Druck für den Kassenwart
- **Pfand spenden (einzelne Becher):** ohne eigene Kachel – im Auszahlen-Fenster „♥ Davon spenden“ mit − / + pro Becher, Rest wird ausgezahlt; im Bon verschiebt „♥ 1 Becher spenden“ bzw. „↩ 1 Becher doch auszahlen“ jeweils einen Becher. Gespendete Becher zählen als zurück, das Geld bleibt als Spende in der Kasse; Spenden getrennt in Tages- und Event-Bericht
- **Zutatenverbrauch:** Artikel → Zutaten (Einheit, Gebinde z. B. Flasche 70 cl, Bestand); Rezept je Cocktail im Artikel. Verbrauch je Tag/Event (Rezept wird beim Verkauf gemerkt), Restbestand und Warnleiste „Bald leer“ an der Kasse, Einkaufsliste (Ø je Verkaufstag × Tage + Puffer − Rest, in Gebinden) zum Drucken und im CSV
- **Inventur (nach Bereichen):** Artikel → Zutaten → „Inventur starten“. Zählbildschirm mit Bereichen (z. B. Bar, Lager – mehrere Geräte zählen gleichzeitig, Zwischenstand liegt auf dem Server, „Pause“ jederzeit), Suche, Filter „Offen/Alle“, gruppiert nach Kategorie. Volle Flaschen und Kartons mit −/+, angebrochene Flaschen per Füllstand-Regler (z. B. 80 % · 0,56 l), Kleinteile wie Minze/Limetten in Stück, „Nichts da“ für 0. Bericht mit Warenwert, Abweichungen in Menge/€ und als Getränke („≈ 14 × Gin Tonic“), Warenwert je Bereich und Kategorie, Druck und CSV
- **Bruch & Verluste:** mit Grund (Bruch, Helfergetränk, Verschüttet, Abgelaufen …) – als ganzes Getränk laut Rezept oder einzelne Zutat; korrigiert den Soll-Bestand, mit Warenwert und Rückgängig
- **Nachkauf:** Artikel → Zutaten → „Nachkauf buchen“: alle Zutaten mit −/+ in Flaschen/Packungen, „Einkaufsliste übernehmen“ füllt die Mengen vor, ein Tipp bucht alles (mit Einkaufswert). „+1 Flasche“ direkt in der Zutatenliste, „Eingekauft – als Nachkauf buchen“ in der Einkaufsliste, letzte Nachkäufe mit Rückgängig
- **Becher im Umlauf:** ausgegebene minus zurückgenommene Pfandbecher und offenes Pfand (Umsatz-Ansicht), Rücklaufquote, Tageswerte; „Neu zählen ab jetzt“ z. B. vor jedem Event
- **Kassenstand:** Kasse mit Anfangsbestand öffnen, Einlagen/Entnahmen mit Grund buchen, laufender Soll-Bestand (Anfang + Barverkäufe − Stornos + Einlagen − Entnahmen), Abschluss mit Zählprotokoll nach Stückelung, Differenz (Fehlbetrag/Überschuss), verbleibendem Wechselgeld und druckbarem Kassenabschluss; Verlauf aller Abschlüsse
- **Umsatz je Stunde:** Säulendiagramm des gewählten Tages (stärkste Stunde hervorgehoben, Antippen zeigt Verkäufe, Ø-Bon, Bar/Karte) plus Stundentabelle
- Tagesumsatz mit Bar/Karte-Aufteilung, MwSt-Tabelle, CSV-Export, Storno für Barverkäufe
- Artikelverwaltung, Terminal koppeln/auswählen/entkoppeln, Akku-/Online-Status
- Optionaler PIN-Schutz, Demo-Modus ohne SumUp-Konto

## Übungsmodus
Chef-App → 🖥 Pi → „Geräte & Akkus“ (oder Einstellungen): je Kasse „🎓 Übung einschalten“ oder „Alle Kassen“. Die Kasse zeigt einen gelben Balken, nur noch die Verkaufsansicht, nichts wird gebucht (kein Umsatz, keine Kasse, kein Bestand, keine Bar-Bestellung), Kartenzahlung wird nur simuliert. Greift innerhalb von ca. 15 Sekunden; Ausschalten ebenso aus der Chef-App.

## Akku-Wächter
Alle Geräte (Kasse, Bar-Display, Preistafel, Chef-App) melden jede Minute ihren Akkustand an den Pi. Einstellungen bzw. Chef-App → 🖥 Pi → „Geräte & Akkus“: Übersicht mit Name, Akku, Ladekabel ⚡, online. Unter 20 % ohne Kabel blinkt oben auf dem Gerät „bitte Ladekabel anschließen“; die Generalprobe meldet schwache Akkus. Gerätename dort einstellbar (z. B. „Kasse 1“).

## Kurzanleitung, Sicherungen wiederherstellen
- **Kurzanleitung für Helfer:** Einstellungen → Generalprobe → „📄 Kurzanleitung“ – eine A4-Seite, automatisch aus euren Einstellungen (Pfand, Helfergetränke, Stempelkarte, Happy Hour, Preise), mit Ansprechpartner.
- **Sicherungen:** Einstellungen → Raspberry Pi → „Sicherungen …“ – Sicherungen von SD-Karte und USB-Stick ansehen (Bons, Umsatz, letzter Verkauf) und zurückspielen. Der aktuelle Stand wird vorher automatisch gesichert („vor-wiederherstellung“).

## Generalprobe, Wechselgeld-Planer, Stempelkarte
- **Generalprobe:** Einstellungen (oder Chef-App → 🖥 Pi) → „Generalprobe starten“: Pi, Version, WLAN, Uhrzeit, Sicherungen, SumUp/Kartenleser, Drucker (Testdruck), Bar-Display/Preistafel online, Kasse, Zutaten, Becher.
- **Wechselgeld-Planer:** Kasse (geschlossen) → „🪙 Wechselgeld-Planer“: Münzen/Scheine aus dem Rückgeld des letzten Verkaufstags (sonst aus den Preisen), in Rollen; übernehmen oder für die Bank drucken.
- **Stempelkarte:** Einstellungen → Stempelkarte (Anzahl Stempel, Kategorien, Papierkarten A4 drucken). Papier: Kasse zeigt „Stempel geben“, volle Karte im Bon einlösen. Digital: Karte mit QR-Code/Code (z. B. K7F3QX), scannen → automatisch stempeln/einlösen.

## Mix (Prebatch), Rückgabe an Händler, Barcode-Scanner
- **Mix:** Zutat anlegen (z. B. „Mojito-Mix“) → „Selbst angesetzter Mix“: Menge je Ansatz + Zutaten. In Cocktail-Rezepten den Mix verwenden. Artikel → Zutaten → „Mix ansetzen“ bucht die Zutaten ab und den Mix zu (rückgängig möglich). Wareneinsatz und Einkaufsliste rechnen den Mix auf die Zutaten um.
- **Rückgabe an Händler:** Artikel → Zutaten → „Rückgabe an Händler“: ungeöffnete Kommissionsware – Bestand runter, Gutschrift bei den Einkäufen (auch in der Abrechnung).
- **Barcodes:** In der App 📷 (Google-Scanner), sonst Handscanner/Eintippen + Enter. Unbekannte Codes einmal einer Zutat zuordnen. Funktioniert bei Nachkauf, Rückgabe und Inventur (+1 Flasche).

## Raspberry Pi per App verwalten, Abrechnung
- **Einstellungen → Raspberry Pi** (und Chef-App → 🖥 Pi): Version, WLAN, Adresse, Temperatur, Speicher, Sicherungen, Warnungen (Unterspannung, Hitze, alte Sicherung …).
- **Aktualisieren** per Knopf (Pi braucht Internet), **Neu starten**, **Herunterfahren**. Voraussetzung: einmal `sudo ~/sumup-kasse/pi/update.sh` mit dieser Version.
- **Abrechnung (PDF):** Umsatz → Event → „Abrechnung für den Kassenwart“ – A4 mit Einnahmen, Pfand, Einkäufen, Ergebnis, Kassenabschlüssen, Artikeln und Unterschriften.

## Bar-App
Dritte Android-App `KasseBar.apk` (orangefarbenes Symbol): zeigt nur die Bar-Ansicht, Bildschirm bleibt an. „⚙“ oben rechts: Kassen-Server, Hell/Dunkel, Gerätename/Akku.

## Chef-App (Live-Umsatz + Inventur)
Zweite Android-App `KasseChef.apk` (eigenes Symbol, läuft neben der Kasse): nur Live-Umsatz und Inventur. Beim ersten Start „Server einstellen“ (Adresse des Pi). Im Browser: `…/#chef`.

## Dunkelmodus, Becher-Bestand, Event-Archiv
- **Dunkelmodus:** Einstellungen → Darstellung (Hell/Dunkel/Automatisch, je Gerät).
- **Glasbruch:** Umsatz → Tag → Becher im Umlauf → „🍸 Glasbruch buchen“: *bei Gästen* (zählt nicht mehr als im Umlauf, Pfand bleibt beim Verein) oder *am Stand* (nur Bestand). Rückgängig möglich, erscheint in Event-Bericht, CSV und Abrechnung.
- **Becher-Bestand:** Umsatz → Tag → Becher im Umlauf → „Becher-Bestand eintragen“. Zeigt Becher am Stand (Besitz − bei Gästen), warnt in der Kasse, „Becher gezählt“ erfasst Schwund, „Zugekauft“ erhöht den Bestand.
- **Event-Archiv:** Umsatz → Event → Zeitraum wählen → „Als Event speichern“ (z. B. „Stadtfest 2026“). „Vergleichen mit …“ zeigt Kennzahlen, Renner und Ø-Umsatz je Stunde gegenüber einem anderen Event.

## Gewinn je Cocktail
- **Gewinn:** Einkaufspreis je Gebinde bei den Zutaten eintragen → Artikel zeigen Wareneinsatz und Marge; Tages- und Event-Bericht zeigen Warenumsatz, Wareneinsatz, Rohgewinn je Artikel sowie Einkäufe und Bruch im Zeitraum.

## Live-Umsatz, Einkaufsvorschlag, Jugendschutz, Offline, USB-Backup
- **Live-Umsatz:** `…/#live` auf dem Handy (nur lesen; mit Kassen-PIN geschützt, wenn eine gesetzt ist).
- **Einkaufsvorschlag für morgen:** Artikel → Zutaten → „Einkaufsvorschlag für morgen“. Basis ist der Verbrauch des letzten Verkaufstags × Erwartung (weniger/gleich/mehr/viel mehr) + Puffer − Bestand.
- **Ausverkauft/knapp:** Kachel zeigt „noch N“ (≤ 5) bzw. „leer?“, Bestand wird nach jedem Verkauf aktualisiert.
- **Jugendschutz:** Altersfreigabe je Artikel (automatisch aus dem Rezept: Spirituosen 18, Wein/Sekt/Bier 16). Vor dem Bezahlen Abfrage „Alter geprüft?“ (abschaltbar).
- **Offline:** Fällt der Server aus, werden Barverkäufe auf dem Gerät gespeichert und automatisch nachgesendet (doppelte Buchung ausgeschlossen). Karte offline gesperrt.
- **USB-Backup:** Stick mit Namen `KASSE` (FAT32/exFAT) einstecken – wird automatisch gesichert (`KASSE-BACKUP/kasse-aktuell.json`).

## Happy Hour, Helfer, Wertmarken, Trinkgeld, Preistafel
- **Happy Hour:** Einstellungen → Zeitfenster; Sonderpreis je Artikel. Preise wechseln automatisch (auch auf dem Server).
- **Helfergetränk / Wertmarke:** im Bon „👤 Helfergetränk“ bzw. „🎟 Wertmarke“; Getränk wird gratis, Verbrauch zählt; Helfergetränke ohne Pfand, bei Wertmarken normales Pfand. Wertmarke wahlweise „1 Marke = 1 Getränk“ oder fester Betrag.
- **Trinkgeld:** bar „Stimmt so“, Karte optional mit Abfrage vor der Zahlung. **Geteilte Zahlung:** im Bar-Fenster Teilbetrag eingeben → „Rest mit Karte“.
- **Preistafel:** `…/#preise` auf Tablet/TV; Happy-Hour-Preise, leere Cocktails durchgestrichen.
  Einstellungen → „Preistafel bearbeiten“: Überschrift, Untertitel, Fußzeile, Artikelauswahl/-reihenfolge, Beschreibung je Artikel.
  **Kundenmonitor:** an der Kasse „Kundenmonitor“ einschalten – die Tafel zeigt dann den aktuellen Bon, Summe, Rückgeld und nach dem Bezahlen „Danke“ + Abholnummer.

## Bluetooth-Bondrucker (Android-App)
Einstellungen → Bondrucker: gekoppelten ESC/POS-Thermodrucker (58/80 mm) auswählen, Testdruck. Alle Ausdrucke (Beleg, Kassenabschluss, Event-Bericht, Einkaufsliste, Inventur) gehen dann an den Drucker. Optional automatisch nach jedem Verkauf: Beleg und/oder Abholzettel mit großer Nummer.

## Raspberry Pi
Der Server läuft auf einem Raspberry Pi: `sudo ./pi/install.sh` richtet alles ein (Dienst mit Autostart, Sicherungen alle 15 Minuten, Uhrzeit vom Kassengerät, optional eigenes WLAN mit `--hotspot`). Anleitung: `pi/README.md`.

## Android-App
Im Ordner `android/` liegt eine Android-App mit SumUp-SDK: Solo Lite direkt per Bluetooth, läuft allein auf dem Gerät oder verbunden mit diesem Server. Details in `android/README.md`.

## Schnellstart
```bash
npm start          # ohne .env → Demo-Modus
# Browser: http://localhost:3000  (Tablet im selben WLAN: http://<IP-des-PCs>:3000)
```

## Live mit Solo Lite
1. SumUp-App auf dem Kassen-Handy/-Tablet installieren, einloggen, Solo Lite per Bluetooth koppeln.
2. Im SumUp-Dashboard einen **Affiliate Key** anlegen; als App-ID die Kennung eintragen, die SumUp für die Übergabe erwartet, und dieselbe in `SUMUP_APP_ID` setzen.
3. Optional einen **API-Schlüssel** + Händlercode eintragen – dann prüft die Kasse jede Zahlung bei SumUp nach (`foreign_transaction_id` = Bon-ID).
4. Die Kasse im Browser **desselben Geräts** öffnen, am besten über HTTPS (für den Rücksprung aus der App).

**Bitte vor dem Echtbetrieb mit einem kleinen Betrag testen.** Payment Switch ist laut SumUp eine Legacy-Schnittstelle für App-zu-App-Übergaben; der Aufruf aus einem Browser ist nicht offiziell dokumentiert. Springt die App nicht zurück, zeigt die Kasse beim nächsten Öffnen „Zahlung offen“ zum manuellen Klären. Die offiziell empfohlene Alternative für Solo Lite wäre eine native App mit dem SumUp Android-/iOS-SDK.

## Live mit Solo (Cloud API)
1. Im SumUp-Dashboard einen **API-Schlüssel** erstellen und den **Händlercode** notieren (zum Testen: Sandbox-Händler + „Virtual Solo“).
2. Einen **Affiliate Key** samt **App-ID** anlegen – die Cloud API verlangt ihn bei jedem Checkout.
3. `.env.example` nach `.env` kopieren und ausfüllen, `POS_PIN` setzen.
4. `npm start`, dann in der App **Einstellungen → Terminal**: Solo abmelden → *Verbindungen → API → Verbinden*, Code eingeben → **Koppeln**.

### Zahlungsstatus
- **Mit `PUBLIC_URL`** (öffentliche HTTPS-Adresse, z. B. via Reverse-Proxy oder Cloudflare Tunnel): SumUp ruft `/api/sumup/webhook` auf. Der Webhook-Inhalt wird nicht blind übernommen, sondern per Transactions-API gegengeprüft.
- **Ohne `PUBLIC_URL`**: Der Server fragt `GET /v2.1/merchants/{code}/transactions?client_transaction_id=…` alle paar Sekunden ab.

## Aufbau
| Datei | Inhalt |
|---|---|
| `server.js` | HTTP-Server, statische Dateien, PIN, Webhook, JSON-Speicher (`data/db.json`) |
| `sumup.js` | SumUp Cloud API: Checkout, Abbruch, Status, Terminals |
| `public/core.js` | Kassenlogik (Artikel, Bons, MwSt, Tagesbericht) – läuft auch im Browser für die Demo |
| `public/index.html` | Oberfläche |

## Wichtig für den Einsatz in Deutschland
Elektronische Kassen müssen nach **KassenSichV** an eine zertifizierte **TSE** angebunden sein, Belege brauchen die TSE-Signatur, und die Kasse muss beim Finanzamt gemeldet werden. Diese App enthält **keine TSE** – für den echten Betrieb ist z. B. eine Cloud-TSE (fiskaly, Deutsche Fiskal, …) nachzurüsten. Kartenumsätze selbst sind in SumUp dokumentiert; Erstattungen erfolgen in der SumUp-App.
