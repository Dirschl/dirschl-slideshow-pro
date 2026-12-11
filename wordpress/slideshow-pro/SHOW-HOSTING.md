# Öffentliche Shows auf einer eigenen Subdomain

1. Richte eine separate HTTPS-Subdomain für die Show-Dateien ein, zum Beispiel
   `https://shows.example.org`. WordPress verwaltet die Einbettung.
2. Installiere den PHP-Upload-Agenten im Ordner `/_sp/`. Nur der Agent braucht
   Skriptausführung. Konfiguriere den restlichen Bereich als statisches Hosting
   ohne Verzeichnislisten.
3. Lege aus der Agent-Vorlage `config.php` an. Trage dieselbe öffentliche
   HTTPS-Adresse und denselben API-Schlüssel wie im WordPress-Plugin ein.
   Die Serverkonfiguration muss den direkten Zugriff auf `config.php` sperren.
4. Hinterlege in den Plugin-Einstellungen die öffentliche Show-URL und, falls
   WordPress und Show-Host auf demselben Server liegen, den lesbaren Pfad zur
   Show-Ablage. Trage die Show-Host-Adresse auch in der Desktop-App unter
   **Veröffentlichen** ein.
5. Prüfe mit einer öffentlichen Testshow die Einbettung und den Dateiabruf.
   Richte Upload-Limits für die gewünschten Dateigrößen ein. Der Upload-Key
   gehört ausschließlich in den Header bzw. in das Schlüsselfeld der App.

Private Shows und verifizierte Original-Downloads werden auf diesem statischen
Uploadweg abgewiesen. Bereits gespeicherte Shows müssen beim Widerruf auf dem
Show-Host gesperrt oder entfernt werden, inklusive alter Cache-Kopien.
