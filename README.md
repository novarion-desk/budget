# Budget

Eigene Budget-App im Stil von YNAB (Umschlag-Budgetierung, Zero-Based Budget): Jeder Franken bekommt einen Job. Läuft als **PWA** (reines HTML, CSS und JavaScript, kein Build-Schritt) auf Handy und Laptop, offline, mit Sicherung als JSON-Datei in Google Drive.

**Stand: Phase 1.** Geplant sind Phase 2 (Sparziele, geplante Transaktionen, einmaliger YNAB-Import) und Phase 3 (Berichte mit Diagrammen).

## Funktionen (Phase 1)

- **Budget:** Monatsansicht mit Pfeilen. Pro Kategorie *Zugewiesen*, *Aktivität*, *Verfügbar*. Oben gross **Zu verteilen** (grün bei 0, gelb wenn Geld übrig, rot bei zu viel zugewiesen).
- **Rollover:** Verfügbar = Verfügbar Vormonat + Zugewiesen + Aktivität. Auch ein **Minus bei überzogenen Kategorien wird mitgenommen** (anders als bei YNAB, wo es auf 0 gesetzt wird). Zu verteilen bleibt dabei unverändert. Das Minus deckst du, indem du im neuen Monat mehr zuweist oder Geld verschiebst.
- **Geld verschieben** zwischen Kategorien (Tipp auf «Verfügbar»).
- **Konten:** Girokonto, Sparkonto, Bargeld; «im Budget» oder «ausserhalb des Budgets»; schliessen/öffnen. **Überweisungen** zwischen Konten (zwei verknüpfte Buchungen).
- **Buchungen:** schnell erfassen (Empfänger mit Autovervollständigung und zuletzt genutzter Kategorie), bearbeiten, löschen, **Split** auf mehrere Kategorien, Suche und Filter (Monat, Kategorie, Konto).
- **Einrichtungsassistent** beim ersten Start: Konten, Startsalden von Hand, Kategorien (Schweizer Standardliste), Geld verteilen. Überspringbar und unter Mehr wieder öffenbar.
- **Kategorien** anlegen, umbenennen, sortieren, ausblenden.
- **Sicherung:** JSON-Export/-Import und **Google Drive** (unverschlüsselt, siehe unten). Vor jedem Import oder Laden wird der alte Stand zwischengespeichert («Vorherigen Stand wiederherstellen»).
- **Demo-Daten** unter Mehr.
- Hell/dunkel nach System. Handy: Navigation unten, grosse Tippflächen. Laptop (ab ca. 900 px): Seitenleiste, Budgettabelle und Buchungen nebeneinander, Tastatur: in der Budgettabelle ↑ ↓ Enter, **N** für eine neue Buchung.

## Geld und Formate

Alle Beträge sind **ganze Rappen** (Integer, nie Fliesskomma). Anzeige `1'234.50`, Datum `TT.MM.JJJJ`; die Formate stehen zentral in `js/format.js`. Beim Eintippen sind `1234.5`, `1'234,50`, `5.-` erlaubt, mehr als zwei Nachkommastellen sind ungültig.

**Verfügbar, Zu verteilen und alle Summen werden immer aus den Rohdaten berechnet** (`js/model.js`, `computeBudget`), nie gespeichert.

- Zu verteilen (bis und mit Monat) = alle Einnahmen auf Budget-Konten minus alle Zuweisungen.
- Einnahme = Buchung mit der Pseudo-Kategorie «Einnahme». Startsalden von Budget-Konten sind Einnahmen.
- Überweisung zwischen zwei Budget-Konten: ohne Kategorie, ändert das Budget nicht. Zwischen Budget- und Ausserhalb-Konto braucht die Budget-Seite eine Kategorie (das Geld verlässt bzw. betritt das Budget).
- Kontrolle, die in den Tests geprüft wird: Summe der Budget-Konten = Zu verteilen + Summe aller Verfügbar.

## Aufbau

```
index.html            Einstiegsseite
manifest.webmanifest  Installierbarkeit
sw.js                 Service Worker (zuerst Netz, sonst Cache; Cache-Version hochzählen)
css/app.css           Gestaltung (responsiv, hell/dunkel)
icons/                App-Icons
js/format.js          Zahlen- und Datumsformat
js/model.js           Datenmodell, Berechnungen, Prüfungen (ohne Browser, testbar)
js/seed.js            Standardkategorien, Demo-Daten
js/store.js, db.js    Zustand und IndexedDB
js/drive.js           Google Drive (Anmeldung, Datei lesen/schreiben)
js/syncdecision.js    Entscheidung beim Abgleich (rein, testbar)
js/sync.js            Abgleich mit Drive
js/ui-*.js, wizard.js, app.js   Oberfläche
tests/                Tests (node:test, ohne Abhängigkeiten)
```

Das Datenmodell (`accounts`, `groups`, `categories` mit reserviertem Feld `goal`, `transactions`, `budgets` je `YYYY-MM`, `scheduled` für Phase 2, `settings`) trägt eine Schema-Version; `migrate()` in `model.js` hebt ältere Daten und Sicherungen an.

## Tests

```
npm test        # oder: node --test tests/*.test.js
```

Braucht nur Node 20 oder neuer, keine Pakete. Geprüft werden Betrags- und Datumsformat, Zu verteilen, Rollover, Überzogen-Regel (Minus über mehrere Monate), Geld verschieben, Überweisungen, Splits, Eingabeprüfung, Sicherungsdatei und der Drive-Abgleich gegen eine nachgebaute Drive-Schnittstelle (Sichern, Laden, Konflikt, nie still überschreiben).

## Veröffentlichen (GitHub Pages)

1. Repo auf GitHub öffnen: **Settings → Pages**.
2. *Source:* «Deploy from a branch», Branch `main`, Ordner `/ (root)`. Speichern.
3. Nach ca. einer Minute läuft die App unter `https://novarion-desk.github.io/budget/`.

Alle Pfade sind relativ, die App läuft daher im Unterordner. **Nach Änderungen an den Dateien die Versionsnummer `CACHE` in `sw.js` erhöhen**, damit Geräte die neue Version laden.

## Installieren

- **Android (Handy):** `https://novarion-desk.github.io/budget/` in **Chrome** öffnen, Menü ⋮ → **«App installieren»** (oder «Zum Startbildschirm hinzufügen»). Danach startet sie wie eine App und läuft offline.
- **Laptop (Chrome oder Edge):** Seite öffnen und in der Adressleiste auf das Installieren-Symbol klicken (oder Menü → «Budget installieren»). Du kannst sie auch einfach im Browser als Lesezeichen nutzen.
- **iPhone (Safari):** Teilen → «Zum Home-Bildschirm».

Die Daten liegen lokal im Browser (IndexedDB) auf jedem Gerät. Für Handy und Laptop zusammen nutzt du die Drive-Sicherung.

## Google-Drive-Sicherung

Unter **Mehr → Mit Google Drive verbinden** meldest du dich mit Google an (Berechtigung `drive.file`: die App sieht nur Dateien, die sie selbst anlegt). Sie legt im Drive-Ordner **«Budget Backups»** die Datei **`budget-backup.json`** an und aktualisiert sie nach Änderungen automatisch (nach wenigen Sekunden, solange eine Anmeldung besteht) oder per Knopf.

- **Unverschlüsselt:** Die Datei ist im Klartext lesbar, wer Zugriff auf dein Google-Konto hat, sieht dein Budget.
- **Beide Geräte, eine Datei:** Beim Öffnen und beim Zurückkehren in die App vergleicht sie den Zeitstempel (`updatedAt`) der Drive-Datei mit dem lokalen Stand und dem Stand des letzten Abgleichs.
  - Nur lokal geändert → sichern.
  - Nur in Drive geändert → **fragen**, ob geladen werden soll.
  - Auf beiden Seiten geändert → **Konflikt**: Du wählst «Drive laden», «Diesen Stand sichern» (Drive wird überschrieben) oder exportierst zuerst den lokalen Stand als Datei. **Es wird nie still überschrieben.**
  - Neues Gerät ohne Daten → fragt, ob der Drive-Stand geladen werden soll.
- Das Anmelde-Token liegt nur im Arbeitsspeicher. Nach einem Neustart meldet sich die App still wieder an, wenn du früher zugestimmt hast; sonst genügt ein Tipp auf «Mit Drive abgleichen».
- Verwendet wird dieselbe öffentliche Google-Client-ID wie in den anderen Apps (`novarion-desk.github.io`, `drive.file`). Die Zeitstempel kommen von den Geräteuhren; sind die Uhren stark verstellt, erkennt die App im Zweifel eher einen Konflikt und fragt.
