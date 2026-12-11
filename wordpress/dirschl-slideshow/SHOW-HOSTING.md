# show.dirschl.com Hosting

Empfohlene Trennung:

1. **WordPress** bleibt unter `https://www.dirschl.com` (Plugin + REST Publish API).
2. **Shows** liegen im Docroot von `https://show.dirschl.com/{slug}/`.

## Plugin-Einstellungen

- **Show-Ablage (Dateisystem):** absoluter Pfad zum Docroot der Subdomain, z. B. `/var/www/show.dirschl.com`
- **Öffentliche Show-URL:** `https://show.dirschl.com`
- **API-Schlüssel:** in der Desktop-App unter „Website veröffentlichen“

## Direkt-Upload (empfohlen)

Medien und Originale gehen **direkt** auf die Subdomain (`show-host/` → `/_sp/`), nicht als ZIP über WordPress.

1. Inhalt von `show-host/` nach `https://show.dirschl.com/_sp/` deployen.
2. `config.php` mit demselben API-Key wie im Plugin.
3. Desktop-App: Show-URL = `https://show.dirschl.com`.

WordPress (`www.dirschl.com`) bekommt nur noch Metadaten (`/register`: Slug, Titel, Folder-URL) plus Analytics/Auth.
Fallback ohne `/_sp/`: bisheriger ZIP-Sync über das Plugin.


## Geschützte Freigaben

- **Offene Embeds / Marketing:** statische Ordner unter `show.dirschl.com` sind ok.
- **Token-/E-Mail-geschützt (App):** Medien über `/show/{slug}` bzw. `/embed/{slug}`
  (Media-Proxy + Download-API).
- **Statischer Export-Gate:** Website-Export schreibt `.htaccess` (kein Directory-Listing;
  `/media/*` nur mit Referer von `show.dirschl.com` / `dirschl.com`). Ist Public View aus
  und ein Access-Token gesetzt, verlangt `index.html` zusätzlich `?access=…`.

## DNS / Webserver

- Subdomain `show.dirschl.com` → gleicher Server, eigener Docroot (nicht `wp-content/uploads`).
- Apache mit `AllowOverride` für `.htaccess` (Referer-Gate in `media/`).
- Directory-Listing deaktivieren.
