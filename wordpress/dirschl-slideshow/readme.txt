=== DIRSCHL Slideshow ===
Stable tag: 2.7.5

WordPress-Plugin für Fotopräsentationen aus Medienordnern und für veröffentlichte Shows aus der Desktop-App Slideshow Pro.

== Medienordner in WordPress ==
Unter Einstellungen → Slideshow → Medienordner wählen Sie einen vorhandenen Ordner. Der erzeugte Shortcode verwendet dieselben Fotos und Bildunterschriften wie Multi Gallery.

[dirschl_slideshow happyfiles_id="48"]
[dirschl_slideshow folder_id="12"]

Die Slideshow zeigt jedes Foto fünf Sekunden lang und blendet zum nächsten über. Für diese Variante genügen die Mediathek und Happy Files oder Real Media Library. Verwenden Sie für vertrauliche Kundenfotos eine geschützte veröffentlichte Show. Lokale Ordner verwenden öffentlich erreichbare Mediathekdateien.

== Wechsel vom bisherigen WordPress-Plugin ==
Installieren und aktivieren Sie DIRSCHL Slideshow. Die Aktivierung schaltet das bisherige Plugin auf derselben Website ab. Vorhandene Shortcodes, Freigaben, API-Schlüssel, Show-Ablage und Statistikdaten werden weiterverwendet.

== Installation ==
Für veröffentlichte Desktop-Shows öffnen Sie Einstellungen → Slideshow → Desktop einrichten.
Kurzfassung:
1. Plugin aktivieren, API-Schlüssel setzen
2. Show-Ablage + öffentliche Show-URL auf die Subdomain zeigen
3. show-host/ nach https://show.DOMAIN/_sp/ deployen (gleicher API-Key)
4. In der App: WP-URL, API-Key, Show-URL speichern und veröffentlichen

== Analytics ==
Tab „Analytics“: Show, Galerie, Wiedergabestart, Ende, vorzeitiges Verlassen,
Teilen, Vollbild, betrachtete Bilder, betrachtete Videos und Downloads je Show.
Der Shortcode funktioniert in jedem WordPress-Theme. Zusätzlich werden
Show-iframes ohne Shortcode erkannt, etwa aus einem HTML- oder Code-Modul.

Ab App 0.1.40 enthält jeder neue Webexport die neue Player-Messung. In WordPress
braucht die Show DIRSCHL Slideshow und einen aktivierten DIRSCHL
Hub-Analytics-Adapter mit wirksamer Einwilligung. Statistiken zu direkten
Show-Aufrufen außerhalb der WordPress-Einbettung erfordern eine eigene
Consent-Integration. Die neuen Ereignisse übertragen keine E-Mail-Adressen,
Dateinamen oder Zugriffstokens.

== Shortcode ==
[dirschl_slideshow slug="meine-show" hero="yes" title="Meine Show"]

Der bisherige Shortcode [slideshow_pro] ist weiterhin verwendbar.

Live-Shows: https://show.DOMAIN/{slug}/

== Multi Gallery ==
Ab 2.6.13 kann DIRSCHL Multi Gallery öffentliche Shows als Bildquelle lesen:

[dirschl_multi_gallery slideshow="meine-show" layout="masonry" cols="3"]

WordPress benötigt Lesezugriff auf die konfigurierte Show-Ablage. Die Bilder
bleiben auf dem Show-Host. Zugriffsgeschützte Shows können mit Token oder bestätigter E-Mail-Freigabe in Multi Gallery angezeigt werden. Originaldownloads folgen den Einstellungen der Show.
Ab 2.6.14 führt die E-Mail-Freigabe in beiden Ansichten über einen zeitlich
begrenzten Bestätigungslink. Verifizierte Originale werden über WordPress
ausgeliefert. Die Lightbox-Ereignisse tragen denselben
Show-Slug in der Slideshow-Pro-Statistik und folgen der Einwilligung des
DIRSCHL Hub Analytics-Adapters.


== E-Mail-Freigabe für Downloads ==
Der Show-Host muss die Zugriffsregeln aus dem Export auswerten (Apache 2.4 mit
AllowOverride). WordPress benötigt Lesezugriff auf die Show-Ablage. Alte
geschützte Web-Exporte müssen mit dem aktualisierten Player und den aktualisierten
Zugriffsregeln erneut veröffentlicht werden. Der Ordnerdownload mit Fortsetzen
steht in Chrome und Edge auch für bestätigte Originale zur Verfügung. Beim
Einzeldownload startet das Original direkt aus der Slideshow. Falls eine
Freigabe erforderlich ist, wird der per E-Mail gesendete Code im Player eingegeben.

== Changelog ==

= 2.7.5 =
* Übernimmt fortlaufende Bild- und Videozählungen während der Wiedergabe.

= 2.7.4 =
* Zählt eingebettete Shows auch ohne Shortcode und mit leerem Show-Slug.
* Erfasst betrachtete Videos in der WordPress-Statistik.

= 2.7.3 =
* Unterstützt verwaltete Show-Freigaben mit eigener Upload-Berechtigung.

= 2.7.2 =
* Berücksichtigt im DIRSCHL Hub konfigurierte Testpfade. Aufrufe dort fließen nicht in die Nutzungsstatistik der Show ein.
