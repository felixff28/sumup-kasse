# Kasse – Android-App

Die App ist eine Hülle um die Web-Kasse aus `../public` und bindet das **SumUp-Android-SDK 7.2.0** ein.
Damit zahlt der Kunde direkt am **Solo Lite per Bluetooth** – ohne SumUp-App und ohne Payment Switch.

## Was die App kann
- Komplette Kasse (Artikel, Pfand, Bar, Kassenstand, Umsatz je Stunde, Küchenansicht …)
- Kartenzahlung über das SumUp-SDK: SumUp-Login, Solo Lite verbinden, Zahlung, Ergebnis + Transaktionscode
- **Ohne Server**: läuft komplett auf dem Gerät, Daten im Gerätespeicher
- **Mit Server** (Einstellungen → Verbindung, z. B. `http://192.168.1.20:3000`): Kasse und Küchen-Tablet teilen die Daten
- Belege drucken über den Android-Druckdienst, CSV-Export über „Speichern unter“
- Bildschirm bleibt an

## Vorbereitung bei SumUp
1. Im SumUp-Dashboard einen **Affiliate Key** anlegen und als App-ID den Paketnamen eintragen,
   z. B. `de.meinladen.kasse`.
2. Denselben Paketnamen in `gradle.properties` bei `KASSE_APP_ID` setzen.
3. Den Affiliate Key entweder in `gradle.properties` (`SUMUP_AFFILIATE_KEY`) eintragen
   oder später in der App unter Einstellungen.

## APK bauen
**Variante A – Android Studio:** Ordner `android/` öffnen, warten bis Gradle synchronisiert hat,
dann *Build → Generate App Bundles or APKs → Build APK(s)*.

**Variante B – GitHub:** Projekt in ein GitHub-Repository hochladen. Der Workflow
`.github/workflows/android.yml` baut die APK automatisch; sie liegt danach unter
*Actions → letzter Lauf → Artifacts → kasse-apk*.

**Variante C – Kommandozeile** (Android SDK + JDK 17 installiert):
```bash
cd android
./gradlew assembleRelease -PKASSE_APP_ID=de.meinladen.kasse -PSUMUP_AFFILIATE_KEY=dein_key
# APK: app/build/outputs/apk/release/app-release.apk
```

Die APK ist zum Testen mit dem Debug-Schlüssel signiert. Für den Play Store eine eigene Signatur einrichten.

## Erster Start
1. Berechtigungen für Standort und Bluetooth erlauben (verlangt das SumUp-SDK).
2. Einstellungen → **SumUp anmelden**.
3. Einstellungen → **Solo Lite verbinden** (SumUp-Seite zum Koppeln des Lesegeräts).
4. Kassieren: „Karte“ → Kunde hält Karte ans Solo Lite. Kartenzahlungen ab 1,00 €.

## Technik
| Datei | Inhalt |
|---|---|
| `KasseApp.java` | `SumUpState.init()` beim App-Start |
| `MainActivity.java` | WebView, lädt `assets/www/index.html` (wird beim Build aus `../public` kopiert) oder den Server; Brücke `window.AndroidPOS` (info, login, logout, readerSettings, pay, print, saveFile, setServerUrl, setAffiliateKey) |

Die Brücke steht nur der eigenen Oberfläche zur Verfügung (App-Inhalte oder eingestellte Server-Adresse).

## Hinweis
Das Projekt wurde nicht in Android Studio kompiliert (keine Verbindung zu Google/Maven in der Erstellungsumgebung).
Versionen laut SumUp-Doku: SDK 7.2.0, minSdk 26, targetSdk 36, AGP 9.2.1, Java 17; Gradle 9.4.1.
Falls der Build an einem SumUp-Import scheitert (`com.sumup.merchant.reader.api.*`), bitte den Paketnamen
mit dem SumUp-Beispielprojekt `sumup/sumup-android-sdk` abgleichen.


## Zwei Apps
Der Build erzeugt `app-kasse-release.apk` (Kasse) und `app-chef-release.apk` (Kasse Chef, Paket `…kasse.chef`, öffnet `#chef`). Das Release `aktuell` enthält `Kasse.apk` und `KasseChef.apk`.
