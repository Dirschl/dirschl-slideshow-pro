# Eigener Show-Host

Der Show-Host unter `/_sp/` verwendet dieselbe API für öffentliche und
geschützte Shows. Das WordPress-Plugin registriert URL und Shortcode und stellt
der Desktop-App bei der Veröffentlichung eine kurzlebige Berechtigung für die
konkrete Show aus. Öffentliche Player und Multi Gallery verwenden ihre
bestehenden URL-Pfade.

## Einmalige Einrichtung

1. Installiere diese Dateien unter `/_sp/` auf dem vorhandenen HTTPS-Show-Host.
   Aktualisiere das Slideshow-Pro-Plugin auf der dazugehörigen WordPress-Site.
   Beide benötigen PHP-Sodium. Der Show-Host benötigt Apache mit
   `mod_rewrite` und aktivierten Rewrite-Regeln in `.htaccess`. Für Magic
   Links braucht der Show-Host PHP-cURL und WordPress einen funktionierenden
   Mailversand.
2. Setze in `/_sp/config.php` den bestehenden Installationsschlüssel unter
   `api_key` und die endgültige HTTPS-Adresse unter `public_url`. Verwende
   unter `private_root` einen einmalig angelegten Ordner mit Rechten `0700`
   außerhalb aller Webordner und Alias-Pfade. Der Speicherordner und der
   öffentliche Show-Ordner müssen auf demselben Dateisystem liegen, damit der
   Host vorhandene Medien bei einem Rechtewechsel atomar verschieben kann.
   Bei ALL-INKL zeigt das KAS unter **Domain → Bearbeiten** die Domain-Ziele.
   Prüfe auch Subdomains und die Übergangsdomain.
   [ALL-INKL-Anleitung zu Domain-Zielen](https://all-inkl.com/wichtig/anleitungen/kas/domain/einstellungen-bearbeiten/einstellungen-uebersicht_503.html)
3. Schließe `/_sp/` und die verwalteten Show-Pfade von Hosting- und CDN-Caches
   aus. Der verwaltete Player liefert `Cache-Control: no-store`. Lösche bei der
   Übernahme zuvor zwischengespeicherter öffentlicher Shows die alten
   Cache-Kopien. Verzeichnislisten und serverseitige Programme bleiben in
   Upload-Ordnern gesperrt.
4. Trage unter **Show-Einstellungen → Veröffentlichen** die HTTPS-Adresse der
   WordPress-Site, den bestehenden Installationsschlüssel und die HTTPS-Adresse
   des Show-Hosts ein. Die App koppelt sich beim ersten Aufruf mit dem Plugin
   und dem Host. Die WP-Installation unterstützt einen gekoppelten Herausgeber.
   Bewahre die Desktop-Datenbank für den Wechsel auf einen anderen Rechner auf.
   Der bisherige gemeinsame Upload-Schlüssel dient der Erstkopplung und für
   noch nicht übernommene Shows.

## Veröffentlichen und Zugriff ändern

- **Veröffentlichen** übernimmt bestehende Shows unter derselben Show-ID und
  URL. Das Plugin stellt die Berechtigung pro Show aus. Der Show-Host sperrt für
  diese Show die alten unbeschränkten Dateiuploads und überträgt bei Updates
  nur die geänderten Dateien.
- **Online-Zugriff übernehmen** ändert den Zugriff einer veröffentlichten Show
  ohne neuen Medienupload. Bei **Token erforderlich** prüft der Host den Code.
  Bei **Token und E-Mail** bestätigt der Zuschauer zusätzlich einen
  Magic Link. Direkte Bild-, Vorschau-, Video-, Audio- und Download-URLs sind
  bei einer geschützten Show nur mit gültigem Zugriff erreichbar.
- **Online-Freigabe zurückziehen** sperrt die Adresse und laufende Sitzungen.
  Eine erneute Freigabe über dieselbe Show kann die bereits vorhandenen
  Medien unter derselben URL wieder verwenden.
- Teste mit unkritischen Fotos. Prüfe bei einer zuvor öffentlichen Show nach
  dem Wechsel die alten direkten Bildlinks in einer frischen Browsersitzung.
  Entferne eventuell vorhandene öffentliche Kopien außerhalb des Show-Hosts.
