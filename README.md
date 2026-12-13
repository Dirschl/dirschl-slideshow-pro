# DIRSCHL Slideshow Pro

Kostenlose Desktop-App für Präsentationen und selbst gehostete Fotogalerien
unter GPLv3. Sie erstellt HTML-Shows in 4K oder Full HD, Offline-ZIPs und
4K-MP4-Videos mit Musik und Untertiteln.

[Downloads und Quellcode-Releases](https://github.com/Dirschl/dirschl-slideshow-pro/releases/latest)
· [Produktseite und Einrichtung](https://www.dirschl.com/app/slideshow-pro/)

## Runtime
- Node.js: `>=20.11.0`
- Recommended local version manager: `nvm use` (uses `.nvmrc`)

## Start
```bash
npm install
npm run dev
```

## Desktop-App

Die Electron-App startet den eingebetteten Next.js-Server selbst und kann nach
der Installation per App-Symbol geöffnet werden. Datenbank, Uploads und Exporte
liegen getrennt vom Programm im jeweiligen App-Datenordner. Der installierte
Desktop-Editor läuft lokal ohne Benutzerverwaltung. Er gehört nicht auf einen
öffentlich erreichbaren Server.

```bash
npm run dev:desktop
npm run dist:mac    # macOS Apple Silicon
npm run dist:win    # Windows x64, NSIS-Installer
npm run dist:linux  # Linux x64, AppImage
```

Die Desktop-Pakete werden für ihr jeweiliges Betriebssystem gebaut. Sie
enthalten die passenden FFmpeg- und FFprobe-Binärdateien. Der Workflow
**Desktop Build** prüft die gepackte Laufzeit mit einer frischen SQLite-Datei
und synthetischen Testbildern. Die Artefakte landen unter `dist/`. Für die
öffentliche macOS-Auslieferung ist zusätzlich eine Developer-ID-Signatur
mit Apple-Notarisierung vorgesehen.

### macOS-Release

Im Schlüsselbund müssen das **Developer ID Application**-Zertifikat mit
privatem Schlüssel und das Notarisierungsprofil liegen. Das Profil wird einmal
mit der Team-ID und einem app-spezifischen Passwort eingerichtet. Die Eingabe
erfolgt im Terminal.

```bash
xcrun notarytool store-credentials slideshow-pro-notary --team-id TEAM_ID
npm run dist:mac:release
```

Den Namen eines bereits eingerichteten Profils kannst du über
`APPLE_KEYCHAIN_PROFILE` an den Release-Befehl übergeben.

Der Release-Build legt das ZIP mit angeheftetem Apple-Ticket unter
`dist/mac-release/<Version>/` ab. Er baut FFmpeg und FFprobe mit dem
H.264-Encoder x264 aus den gepinnten Quellen und legt Quellen und Lizenzen bei.
Dafür braucht der Build-Mac Xcode und `pkg-config`.
Für ein bereits signiertes Paket setzt
`npm run dist:mac:notarize` bei der Notarisierung an. Wenn Apple schon eine
Einreichungs-ID zurückgegeben hat, kann der Lauf mit
`npm run dist:mac:notarize -- EINREICHUNGS_ID` an dieser Stelle fortgesetzt werden.

### Desktop-Updates

Installierte Desktop-Versionen prüfen beim Start und danach im Hintergrund
auf GitHub Releases. Der Menüpunkt **Nach Updates suchen …** startet eine
manuelle Prüfung. Nach dem Download kann die App das Update installieren und
neu starten, sobald laufende Vorgänge abgeschlossen sind.

Zum veröffentlichten Release gehören der notarisierte macOS-ZIP-Export mit
`latest-mac.yml`, der Windows-NSIS-Installer mit `latest.yml` und das
Linux-AppImage mit `latest-linux.yml`. Lade die zugehörigen Blockmaps mit hoch,
wenn sie beim Build entstanden sind. Die macOS-Metadaten bezeichnen exakt das
nach der Notarisierung erzeugte ZIP. Verwende für Updates dieselbe
Developer-ID wie für die installierte Version.

## 4K-Videoexport

Unter **Show-Einstellungen → Export** erzeugt „Show als 4K Video exportieren“
eine echte UHD-Datei mit 3840 × 2160 Pixeln, 30 fps, H.264-Video und AAC-Audio.
Bild-, Video- und Text-Slides, Überblendungen, Musik und Untertitel werden
berücksichtigt; zusätzlich kann eine SRT-Datei heruntergeladen werden.

## Zerstörungsfreier Bildzuschnitt

Jeder Bild-Slide besitzt im Editor die Aktion **Einrichten**. Ein sichtbarer
16:9-Rahmen zeigt den späteren 4K-Ausschnitt; das Bild kann darin verschoben und
bis zu 4× gezoomt werden. Beim Speichern entsteht eine neue 3840 × 2160
Arbeitsfassung. Originaldatei, Originaldateiname und der separat gepflegte
Anzeigetitel werden dabei nicht verändert.

## Website-Hero und Vollbild

Im Sharing-Dialog stehen eine normale Embed-URL und eine fertige Hero-URL zur
Verfügung. Der Hero-Modus füllt die Fläche per `cover`, blendet native
Video-Steuerleisten aus und zeigt einen Vollbildknopf.

Direktes Embed:

```html
<iframe
  src="https://slides.example.com/embed/meine-show?fit=cover&amp;controls=0"
  title="Meine Slideshow"
  style="display:block;width:100%;height:clamp(420px,72vh,900px);border:0;background:#000"
  loading="eager"
  allow="autoplay; fullscreen"
  allowfullscreen
></iframe>
```

WordPress:

```text
[slideshow_pro slug="meine-show" base_url="https://slides.example.com" hero="yes" fit="cover"]
```

Bei verwalteten Veröffentlichungen prüft der Show-Host den Zugriff auf
geschützte Inhalte unter derselben Show-Adresse. Beim Veröffentlichen
werden freigegebene Slides und Tonspuren übernommen.

### Website veröffentlichen (WordPress)

Unter **Show-Einstellungen → Publish** kannst du öffentliche Shows mit
4K-, 1920- und Vorschaubildern auf deinem eigenen Hosting veröffentlichen.

1. Installiere den Ordner `wordpress/dirschl-slideshow/` als Plugin auf deiner
   WordPress-Website. Verwende die endgültige HTTPS-Adresse deiner Installation.
2. Erzeuge in **Einstellungen → Slideshow Pro** einen individuellen API-Schlüssel
   und trage ihn nur im Schlüsselfeld der Desktop-App ein. Halte den Schlüssel
   aus URLs, Shortcodes und Support-Screenshots heraus. Ersetze einen bekannt
   gewordenen Schlüssel auf allen verbundenen Hosts.
3. Das Feld **Show-Host** kannst du für WordPress-Hosting leer lassen. Wenn du
   einen eigenen Show-Host betreibst, installiere dort den
   [PHP-Upload-Agenten](show-host/README.md).
4. Veröffentliche zuerst eine **Testshow mit unkritischen Fotos**. Prüfe, dass sie
   von deiner vorgesehenen Domain lädt, und dass Originaldateien nur bei bewusst
   aktivierten Original-Downloads vorhanden sind.

### Datenschutz und Freigabe zurückziehen

- **Öffentlich** bedeutet, dass auch direkte Links zu Bildern und Vorschauen
  erreichbar sind. Original-Downloads teilen die Originaldateien einschließlich
  möglicherweise vorhandener Standort- und Kameradaten.
- Öffentliche und geschützte Shows auf dem Show-Host haben dieselbe
  Veröffentlichungs-API. Das WordPress-Plugin stellt die Upload-Berechtigung
  pro Show automatisch aus. Die App kann die Sichtbarkeit unter derselben URL
  ändern. [Show-Host einrichten](show-host/README.md)
- Zum Zurückziehen einer älteren Veröffentlichung zuerst den Zugriff auf den
  **Show-Ordner auf dem Host** sperren oder den Ordner entfernen. Danach die
  WordPress-Einbettung entfernen und Server-/CDN-Caches leeren. Prüfe den alten
  Link und die Dateien in einer frischen Browsersitzung. Lokale Einstellungen
  ändern bereits hochgeladene Kopien nicht.
- Ein **Offline-HTML-ZIP** enthält abspielbare Medien und funktioniert lokal
  über `index.html`. Empfänger können die eingebetteten Dateien ansehen und
  kopieren. Für eine private Weitergabe muss der Übertragungsweg selbst
  geschützt sein.

Der Hero füllt seine Fläche per `cover`. Der sichtbare Vollbildknopf wechselt
direkt aus dem eingebetteten Player in die Vollbildansicht. Für diesen statischen
Export werden weder Slideshow-Pro-Server noch Datenbank oder Anmeldung benötigt.
Der Shortcode erzeugt standardmäßig einen responsiven 16:9-Rahmen. Für Divi kann
alternativ der vollständige Inhalt aus `DIVI-IFRAME.html` in ein Code-Modul
eingefügt werden.
Die Bedienelemente werden nach kurzer Mausruhe automatisch ausgeblendet. Ein
Klick auf das laufende Bild öffnet die Übersicht; mit einem Klick auf eine
Vorschau startet die Show an der gewählten Stelle weiter.
Der Website-Player lädt das jeweils nächste Bild im Hintergrund vor. Bei einer
harten Blende bleibt das aktuelle Bild sichtbar, bis der Nachfolger vollständig
geladen und dekodiert ist; eine schwarze Zwischenfläche entsteht dadurch nicht.
Sichtbare Vor-/Zurück-Pfeile gibt es nicht. `←` und `→` wechseln Bilder,
`↑` und `↓` wechseln Musiktitel. Auf Mobilgeräten entsprechen horizontale
Wischgesten dem Bildwechsel und vertikale Wischgesten dem Musikwechsel. Musik-
und Vollbildknopf befinden sich rechts oben.

In der Desktop-App werden Website-ZIP, 4K-Video und SRT-Untertitel direkt im
persönlichen Ordner **Downloads** gespeichert. Die App-Daten enthalten nur die
Arbeitsdaten der Shows, nicht die neu erzeugten Exporte.

## Betrieb und Komponenten

- Die Desktop-App bearbeitet Shows lokal. Sie startet ihren eigenen lokalen Editor.
- Das Plugin **DIRSCHL Slideshow** registriert veröffentlichte Shows in WordPress,
  stellt Shortcodes und zustimmungsbasierte Statistiken bereit und koppelt sich
  mit dem PHP-Show-Host.
- Der PHP-Show-Host liefert die Dateien aus und prüft bei geschützten Shows
  den Zugriff. Die Dateien werden auf dem eigenen Hosting gespeichert.
- **DIRSCHL Multi Gallery** kann dieselbe Online-Show zusätzlich als Bildergalerie
  mit Lightbox anzeigen.

## Media Tooling Notes
- Image derivatives use macOS `sips`.
- Video derivatives use `ffmpeg` if available, with automatic fallback to original file.
