# Änderungen

## 0.1.65

- Veröffentlichte Shows zählen eingebettete Aufrufe auch bei einem normalen iframe und bei einem leeren Show-Slug.
- Die Statistik erfasst betrachtete Videos und übernimmt Bild- und Videozählungen schon während der Wiedergabe.
- Der Vollbildwechsel wird erfasst, sobald die Show im Vollbild läuft.
- Der WordPress-Shortcode ist für jedes Theme beschrieben, nicht nur für Divi.

## 0.1.64

- Startet ein Video wegen der Autoplay-Regeln stumm, aktiviert der erste Klick ins Bild oder der Wechsel ins Vollbild den Ton. Die gewählte Stummschaltung bleibt erhalten.
- Beim Veröffentlichen erhält die Player-Datei eine Kennung aus ihrem Inhalt. Browser laden dadurch die aktuelle Fassung.
- Der Videoexport berücksichtigt die Dauer der Videofolien und ihre Tonspuren.

## 0.1.63

- Die Desktop-App sucht auf GitHub nach Updates und kann sie nach abgeschlossenen Vorgängen installieren.
- Die Show-Liste lässt sich durchsuchen. Beim Start und nach der Show-Auswahl erhält der Player den Tastaturfokus.
- Video-Folien unterstützen eigene Vorschaubilder, nachträglich editierbare YouTube-Links und ein automatisches Ausblenden der Steuerung.
- Die Anzeigedauer einer Folie steuert die Sichtbarkeit ihres Videountertitels. Die native YouTube-Spur lässt sich mit `cc_load_policy=0` zum Start abwählen.
- Die Online- und Upload-Buttons zeigen ausstehende Änderungen an. Die App merkt sich den zuletzt vollständig veröffentlichten Stand.
- Das Einfüge-Menü hat den Eintrag „Abbrechen“. Klicks setzen die Folienauswahl, die beim Ziehen erhalten bleibt.

## 0.1.62

- Lokale Beispielshow mit drei Bildern und Musik, vollständig offline verwendbar.
- HTML/JS-Export in 4K oder Full HD mit eigenständigem Offline-ZIP.
- Lokaler 4K-MP4-Export mit FFmpeg, Musik und gerenderten Untertiteln.
- Verwaltete Show-Freigaben auf dem eigenen Host mit Zugangscode, optionalem
  Magic Link und kurzlebigen Veröffentlichungsberechtigungen pro Show.
- Upload-Fortschritt und inkrementelle Übertragung neuer und geänderter Dateien.
- Zuschnitt, editierbare Bildtitel und Alternativtexte, frei platzierbares
  Wasserzeichen und wiederverwendbare Untertitelstile.
- WordPress-Einbettung, Einwilligung für Statistiken und Unterstützung für
  DIRSCHL Multi Gallery.
