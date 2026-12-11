# DIRSCHL Slideshow – Installation für Slideshow Pro

Diese Anleitung richtet die **sichere Variante** ein:

- **WordPress** (`www.dirschl.com`) — nur Metadaten, Shortcode, Analytics, Magic-Link
- **Show-Subdomain** (`show.dirschl.com`) — alle Show-Dateien (Player, Medien, Originale)
- **Desktop-App** — erstellt Shows lokal und lädt Dateien **direkt** auf die Subdomain

Große Originale laufen **nicht** mehr als Mega-ZIP durch WordPress. Das ist robuster und die empfohlene Produktionseinrichtung.

---

## 1. Überblick

| Komponente | Rolle |
|------------|--------|
| Desktop-App (Nextron) | Editor, lokale Library, Publish |
| Plugin unter WP | API-Key, Shortcode, Analytics/Auth |
| Show-Host `/_sp/` | Datei-Upload direkt in den Docroot der Subdomain |
| Öffentliche URL | `https://show.dirschl.com/{slug}/` |

---

## 2. WordPress-Plugin

1. Plugin **DIRSCHL Slideshow** installieren und aktivieren.
2. Dashboard → **Einstellungen → Slideshow → Einstellungen**.
3. **API-Schlüssel** notieren (oder neu erzeugen).
4. Empfohlene Felder:
   - **Show-Ablage:** absoluter Pfad zum Docroot der Subdomain, z. B. `/www/htdocs/…/show.dirschl.com`
   - **Öffentliche Show-URL:** `https://show.dirschl.com`
5. Speichern.

Der API-Schlüssel gilt für App **und** Show-Host (`config.php`).

---

## 3. Subdomain `show.dirschl.com`

1. DNS: `show` → gleicher Server wie WordPress (oder eigener Docroot).
2. Docroot der Subdomain **nicht** unter `wp-content/uploads` legen.
3. PHP für diese Subdomain aktivieren (mindestens für den Ordner `/_sp/`).
4. Inhalt des Ordners `show-host/` aus dem Projekt nach
   `https://show.dirschl.com/_sp/`
   kopieren (Dateien: `index.php`, `.htaccess`, `config.sample.php`).
5. `config.sample.php` → `config.php` umbenennen und eintragen:

```php
return array(
    'api_key'    => 'GLEICHER_KEY_WIE_IM_PLUGIN',
    'shows_root' => '', // leer = Docroot (= Elternordner von _sp)
    'public_url' => 'https://show.dirschl.com',
);
```

6. PHP-Limits für **Einzeldateien** (Originale), z. B. in der Subdomain:

```ini
upload_max_filesize = 64M
post_max_size = 64M
```

7. Test im Browser oder per curl:

```bash
curl -s "https://show.dirschl.com/_sp/?action=ping" \
  -H "X-Slideshow-Pro-Key: DEIN_KEY"
```

Erwartete Antwort enthält `"ok":true` und `"service":"slideshow-pro-show-host"`.

**Warum sicher?** Medien und Originale gehen dateiweise auf die Subdomain. WordPress bekommt nur Slug, Titel und Shortcode (`/register`). Kein 600‑MB-ZIP durch die Plugin-Domain.

---

## 4. Desktop-App

1. Aktuelle Slideshow-Pro-App installieren.
2. Show öffnen → Zahnrad → **Website veröffentlichen**:
   - **Website (WordPress API):** `https://www.dirschl.com`
   - **API-Schlüssel:** wie im Plugin
   - **Show-URL:** `https://show.dirschl.com`
3. Speichern, dann **Auf Website veröffentlichen**.

Ablauf:

1. Player/Medien werden exportiert und **direkt** auf den Show-Host geladen.
2. Sobald die Show steht → Link ist nutzbar (`show_ready`).
3. Originale folgen dateiweise mit Zähler (z. B. 12/40).
4. WordPress speichert nur die Metadaten für Shortcode/Analytics.

Ohne `/_sp/` fällt die App automatisch auf den älteren ZIP-Weg über das Plugin zurück (nicht empfohlen).

---

## 5. Shortcode in WordPress

```text
[dirschl_slideshow slug="mein-slug" hero="yes" title="Titel"]
```

Die Show selbst liegt unter `https://show.dirschl.com/mein-slug/`.

---

## 6. Checkliste

- [ ] Plugin aktiv, API-Key gesetzt
- [ ] Show-URL + Ablage-Pfad auf Subdomain zeigen
- [ ] `/_sp/` deployed, `config.php` mit gleichem Key
- [ ] `ping` liefert `ok`
- [ ] App: WP-URL + Key + Show-URL gespeichert
- [ ] Erster Publish: Show-Link öffnet, Originale zählen hoch
