=== DIRSCHL Slideshow Pro ===
WordPress-Plugin für Shortcodes, Metadaten-Register und Analytics.
Medien/Originale liegen auf Ihrem eigenen Show-Host (Subdomain/Server) – nicht bei DIRSCHL.

== Installation ==
Dashboard → Einstellungen → DIRSCHL Slideshow Pro → Tab „Install“ (Schritt-für-Schritt).
Kurzfassung:
1. Plugin aktivieren, API-Schlüssel setzen
2. Show-Ablage + öffentliche Show-URL auf die Subdomain zeigen
3. show-host/ nach https://show.DOMAIN/_sp/ deployen (gleicher API-Key)
4. In der App: WP-URL, API-Key, Show-URL speichern und veröffentlichen

== Analytics ==
Tab „Analytics“: Show, Galerie, Wiedergabestart, Ende, vorzeitiges Verlassen,
Teilen, Vollbild, betrachtete Bilder und Downloads je Show.

Ab App 0.1.40 enthält jeder neue Webexport die neue Player-Messung. In WordPress
braucht die Show das Slideshow-Pro-Plugin ab 2.6.12 und einen aktivierten DIRSCHL
Hub-Analytics-Adapter mit wirksamer Einwilligung. Statistiken zu direkten
Show-Aufrufen außerhalb der WordPress-Einbettung erfordern eine eigene
Consent-Integration. Die neuen Ereignisse übertragen keine E-Mail-Adressen,
Dateinamen oder Zugriffstokens.

== Shortcode ==
[slideshow_pro slug="meine-show" hero="yes" title="Meine Show"]

Live-Shows: https://show.DOMAIN/{slug}/

== Multi Gallery ==
Ab 2.6.13 kann DIRSCHL Multi Gallery öffentliche Shows als Bildquelle lesen:

[dirschl_multi_gallery slideshow="meine-show" layout="masonry" cols="3"]

WordPress benötigt Lesezugriff auf die konfigurierte Show-Ablage. Die Bilder
bleiben auf dem Show-Host. Zugriffsgeschützte Shows sind nicht als öffentliche
Galerie verfügbar. Originaldownloads folgen den Einstellungen der Show.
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
