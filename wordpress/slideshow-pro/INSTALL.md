# Slideshow Pro auf dem eigenen Server

Der statische Upload ist für **öffentliche Shows** vorgesehen. Bilder und
Vorschauen sind über direkte Links erreichbar. Verwende eine Testshow mit
synthetischen oder ausdrücklich für die Veröffentlichung freigegebenen Bildern.

1. Installiere und aktiviere dieses Plugin auf deiner HTTPS-WordPress-Website.
2. Erzeuge unter **Einstellungen → DIRSCHL Slideshow Pro** einen individuellen
   API-Schlüssel. Kopiere ihn ausschließlich in das Schlüsselfeld der App.
3. Trage unter **Show-Einstellungen → Veröffentlichen** die endgültige
   HTTPS-Adresse deiner WordPress-Installation ein. Bei WordPress-Hosting
   bleibt der optionale Show-Host leer.
4. Stelle das Server-PHP-Temp-Verzeichnis außerhalb des öffentlichen
   Webroots und des Upload-Ordners bereit. Deaktiviere Verzeichnislisten sowie
   Skriptausführung im Upload-Bereich. Original-Downloads bleiben aus, sofern
   du die Originale samt Metadaten nicht bewusst öffentlich bereitstellen willst.
5. Veröffentliche die Testshow. Prüfe, dass sie über die erwartete Domain
   erreichbar ist und keine Originaldateien vorliegen, solange Downloads aus
   sind. Einbindung per `[slideshow_pro slug="mein-slug" hero="yes"]`.

Für einen separaten Show-Host findest du die Schritte unter
[Show-Hosting](SHOW-HOSTING.md). Bei Widerruf entferne oder sperre zuerst die
Dateien auf dem Host und leere alle Website- und CDN-Caches. Kontrolliere
anschließend den alten Link in einer frischen Browsersitzung.

## Gemeinsame Veröffentlichung

Der WordPress-Schlüssel verbindet die Desktop-App bei der ersten
Veröffentlichung mit diesem Plugin und dem Show-Host. Danach stellt WordPress
eine eigene kurzlebige Berechtigung pro Show aus. Das Plugin registriert die
bestehenden Slugs und Shortcodes und sendet bei Bedarf Magic Links.

Für gekoppelte Installationen laufen die Dateiuploads direkt über den
Show-Host. [Show-Host einrichten](../../show-host/README.md)
