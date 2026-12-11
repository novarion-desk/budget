# Budget

Eigene Budget-App im Stil von YNAB (Umschlag-Budgetierung, Zero-Based Budget): Jeder Franken bekommt einen Job. Läuft als **PWA** (reines HTML, CSS und JavaScript, kein Build-Schritt) auf Handy und Laptop, offline, mit Sicherung als JSON-Datei in Google Drive.

**Stand: Phase 3.** Phase 1 (Umschlag-Budget), Phase 2 (Sparziele, geplante Buchungen, einmaliger YNAB-Import) und Phase 3 (Berichte mit Diagrammen, Alter des Geldes) plus neues Layout.

## Funktionen (Phase 1)

- **Budget:** Monatsansicht mit Pfeilen. Pro Kategorie *Zugewiesen*, *Aktivität*, *Verfügbar*. Oben gross **Zu verteilen** (Himmelblau bei 0, Indigo wenn Geld übrig, rot bei zu viel zugewiesen).
- **Rollover:** Verfügbar = Verfügbar Vormonat + Zugewiesen + Aktivität. Auch ein **Minus bei überzogenen Kategorien wird mitgenommen** (anders als bei YNAB, wo es auf 0 gesetzt wird). Zu verteilen bleibt dabei unverändert. Das Minus deckst du, indem du im neuen Monat mehr zuweist oder Geld verschiebst.
- **Geld verschieben** zwischen Kategorien (Tipp auf «Verfügbar»).
- **Konten:** Girokonto, Sparkonto, Bargeld; «im Budget» oder «ausserhalb des Budgets»; schliessen/öffnen. **Überweisungen** zwischen Konten (zwei verknüpfte Buchungen).
- **Buchungen:** schnell erfassen (Empfänger mit Autovervollständigung und zuletzt genutzter Kategorie), bearbeiten, löschen, **Split** auf mehrere Kategorien, Suche und Filter (Monat, Kategorie, Konto).
- **Einrichtungsassistent** beim ersten Start: Konten, Startsalden von Hand, Kategorien (Schweizer Standardliste), Geld verteilen. Überspringbar und unter Mehr wieder öffenbar.
- **Kategorien** anlegen, umbenennen, sortieren, ausblenden.
- **Sicherung:** JSON-Export/-Import und **Google Drive** (unverschlüsselt, siehe unten). Vor jedem Import oder Laden wird der alte Stand zwischengespeichert («Vorherigen Stand wiederherstellen»).
- **Demo-Daten** unter Mehr.
- Hell/dunkel nach System. Handy: Navigation unten, grosse Tippflächen. Laptop (ab ca. 900 px): Seitenleiste, Budgettabelle und Buchungen nebeneinander, Tastatur: in der Budgettabelle ↑ ↓ Enter, **N** für eine neue Buchung.

## Funktionen (Phase 2)

- **Sparziele pro Kategorie** (Mehr → Kategorien → 🎯, oder Tipp auf den Balken in der Monatsansicht). Drei Arten:
  - *Monatlich:* jeden Monat soll mindestens der Betrag zugewiesen werden (Miete, Abos). Gedeckt, sobald «Zugewiesen» den Betrag erreicht.
  - *Bis Datum:* Gesamtbetrag bis zu einem Datum. Die App rechnet den nötigen Monatsbetrag aus: (Ziel − Verfügbar zu Monatsbeginn) ÷ verbleibende Monate, aufgerundet, der Fälligkeitsmonat zählt mit. Nach dem Datum wird der Rest sofort verlangt.
  - *Mindestbestand:* Verfügbar soll nicht unter den Betrag fallen. Fehlt etwas (auch durch ein mitgenommenes Minus oder eine Ausgabe), zeigt die App den Auffüllbetrag.
  - In der Monatsansicht: Fortschrittsbalken pro Kategorie, «Es fehlen CHF …» in Indigo, «gedeckt» in Himmelblau, eine Zusammenfassung über der Tabelle und der Knopf **«Alle Ziele füllen»**. Er weist die fehlenden Beträge der Reihe nach (Reihenfolge der Kategorien) zu, soweit «Zu verteilen» reicht; die letzte Kategorie bekommt dann nur den Rest.
- **Geplante Buchungen** (Mehr → Geplante Buchungen): einmalig, täglich, wöchentlich, alle 2/4 Wochen, monatlich, alle 2/3/4/6 Monate, jährlich, alle 2 Jahre; Ausgabe, Einnahme oder Überweisung. Monatsrhythmen halten den Ankertag (31.01. → 28.02. → 31.03., Schaltjahr inbegriffen).
  - **Fällige Termine** schlägt die App beim Öffnen vor (und wenn du nach längerer Zeit zurückkehrst): *Übernehmen*, *Ändern* (nur für diese eine Buchung) oder *Überspringen*; «Alle übernehmen». **Verpasste Termine** werden nachgeholt, einer nach dem anderen mit dem ursprünglichen Datum. Einmalige Vorlagen verschwinden danach.
  - **Schnellerfassung** zum Abtippen der YNAB-Liste «Scheduled»: Das Fenster bleibt offen (*Speichern + nächste* oder Enter), Konto, Rhythmus und Datum bleiben stehen.
  - **Optional: Import aus YNAB-API-JSON** (`scheduled_transactions` mit `date_next`, `frequency`, `amount` in Milliunits, `payee_name`, `category_name`, `account_name`). Der Token gehört nie ins Repo; die Datei lädst du von Hand und die App liest sie nur lokal.
- **Einmaliger YNAB-Import** (Mehr → YNAB-Import, oder im Einrichtungsassistenten), siehe unten.

## Funktionen (Phase 3)

- **Berichte** (neuer Tab): Zeitraum *Monat*, *3 Monate* oder *Jahr*, mit Pfeilen verschiebbar. Alle Diagramme zeichnet die App selbst als SVG (`js/charts.js`, keine Bibliothek). Ein Tipp (oder Enter) auf einen Balken oder Punkt zeigt den genauen Betrag, unter jedem Diagramm gibt es «Als Tabelle anzeigen».
  - *Ausgaben nach Kategorie:* Balkenrangliste, die 8 grössten Kategorien einzeln, der Rest als «Übrige». Netto: Rückerstattungen verringern die Ausgabe.
  - *Einnahmen gegen Ausgaben:* gruppierte Balken pro Monat (mindestens die letzten 6 Monate, bei «Jahr» 12).
  - *Vermögen auf Budget-Konten:* Linie mit dem Stand am Monatsende (gleicher Zeitraum).
  - Kennzahlen Einnahmen, Ausgaben und Saldo des gewählten Zeitraums. Zählt nur Konten im Budget; Startsalden und Überweisungen zwischen Budget-Konten sind weder Einnahme noch Ausgabe, eine Überweisung auf ein Konto ausserhalb des Budgets zählt wie im Budget als Ausgabe ihrer Kategorie. Berechnung: `js/reports.js`, Tests: `tests/reports.test.js`.
- **Alter des Geldes** (FIFO, in Tagen): Jeder eingenommene Franken wartet in einer Warteschlange, eine Ausgabe verbraucht die ältesten zuerst. Angezeigt wird der betragsgewichtete Durchschnitt der letzten 10 Ausgaben, im Budget unter «Zu verteilen» und in den Berichten. Startsalden haben ein unbekanntes Alter und zählen nicht in den Durchschnitt (solange nur sie ausgegeben werden, steht «–»). Abschaltbar unter Mehr → Darstellung.
- **Neues Layout** (an Material 3 Expressive angelehnt): untere Navigation mit fünf Tabs (Symbol, Beschriftung, runde Markierung) und seitliche Navigation am Laptop; jede Seite beginnt mit grossem Titel und grauer Beschreibung; Inhalt in runden Karten; alle Listen mit derselben Zeilenstruktur (farbiges Symbol, fetter Name, graue Beschreibung, Wert oder Badge, Pfeil); pro Bereich eine Akzentfarbe (alles in Blautönen: Budget Blau, Konten Himmelblau, Buchungen Indigo, Berichte Tiefblau), Rot nur für Warnungen und Minusbeträge, kein Grün und Gelb; Tippflächen mindestens 48 px (in Tabellen am Laptop 40 px).
- **Design wählbar** unter Mehr → Darstellung: Automatisch (System), Hell, Dunkel, Schwarz (reines Schwarz für OLED). Gilt pro Gerät und gehört nicht zur Sicherung.
- Abstände, Schriftgrössen, Rundungen und Farben sind CSS-Variablen am Anfang von `css/app.css`.

## YNAB-Import (einmalig)

Dateien: in YNAB im Browser *Export Plan* → zwei Dateien, die **Plan-Datei** (`Month, Category Group/Category, Category Group, Category, Budgeted, Activity, Available`) und die **Register-Datei** (`Account, Flag, Date, Payee, Category Group/Category, Category Group, Category, Memo, Outflow, Inflow, Cleared`). Beide gleichzeitig oder nacheinander wählen; die App erkennt sie an den Spalten. Ziele, Notizen zu Kategorien und geplante Buchungen sind nicht im Export.

Tolerant gelesen werden: Trennzeichen Komma, Semikolon oder Tab; Zeichensatz UTF-8, Windows-1252 und UTF-16; Spaltennamen ohne Beachtung der Schreibweise (unbekannte Spalten werden ignoriert); Beträge mit Apostroph, Punkt oder Komma, mit oder ohne «CHF»; Datum als `JJJJ-MM-TT`, `TT.MM.JJJJ`, `TT/MM/JJJJ` oder `MM/TT/JJJJ` (wird erkannt; ist es nicht eindeutig, steht ein Hinweis und man kann es von Hand wählen); Monate als `2026-12`, `Dec 2026`, `Dez 2026`, `12/2026`.

Ablauf: Dateien wählen → Konten zuordnen (Typ, «im Budget»; Konten ohne Kategorien gelten als «ausserhalb», Vorschlag aus dem Namen) → **Kontrolle** (Anzahl, Kontosalden App gegen YNAB, Verfügbar je Kategorie gegen YNAB, Hinweise) → Importieren. Vorher lässt sich der bisherige Stand als Datei sichern, und er bleibt als «vorheriger Stand» erhalten (Mehr → «Vorherigen Stand wiederherstellen»).

Zwei Modi:

- **Neustart ab diesem Monat (empfohlen):** Pro Konto der Saldo bis Monatsende als *Startsaldo* (heute gebucht, bei Budget-Konten als Einnahme), pro Kategorie das *Verfügbar* dieses Monats aus der Plan-Datei als Startzuweisung, keine alten Buchungen. Bereits erfasste Buchungen und Zuweisungen für spätere Monate werden übernommen. Konten mit Saldo 0 und ohne spätere Buchungen sind vorab abgewählt. Die Kontrolle stimmt hier mit YNAB überein.
- **Ganze Historie:** Alle Buchungen, alle monatlichen Zuweisungen (`Budgeted`). Weil die App ein Minus mitnimmt und YNAB es am Monatsende auf 0 setzt, können alte Monate bei «Verfügbar» abweichen; die Kontrolle listet jede Abweichung.

Umsetzung: Payee «Transfer : Konto» wird eine verknüpfte Überweisung (jede Paarung nur einmal; bei Überweisungen zwischen Budget- und Ausserhalb-Konto trägt die Budget-Seite die Kategorie). «Inflow: Ready to Assign» wird Einnahme, «Starting Balance» wird Startsaldo. Splits (Memo `Split (1/2) …`) werden wenn vollständig zu einer Buchung mit Split zusammengeführt, sonst als einzelne Buchungen übernommen (mit Hinweis). Buchungen ohne Kategorie landen in «Importiert → Nicht zugeordnet». Die Gruppe «Hidden Categories» wird ausgeblendet. Alles Weitere (Überweisung ohne Gegenbuchung, Betrag 0, ungültige Zeilen) erscheint als Hinweis in der Kontrolle. Code und Tests: `js/ynab.js`, `tests/ynab.test.js` (nur selbst erzeugte Beispieldateien; echte Dateien gehören nicht ins Repo).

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
js/goals.js           Sparziele: Status, nötiger Monatsbetrag, «Alle Ziele füllen» (rein, testbar)
js/scheduled.js       Geplante Buchungen: Rhythmen, Fälligkeit, Verbuchen (rein, testbar)
js/ynab.js            YNAB-Import: Dateien lesen, Zustand aufbauen, Kontrolle (rein, testbar)
js/reports.js         Berichte: Ausgaben nach Kategorie, Einnahmen/Ausgaben, Vermögensverlauf, Alter des Geldes (rein, testbar)
js/charts.js          SVG-Diagramme als Text (Balken, gruppierte Balken, Linie; rein, testbar)
js/theme.js           Design Automatisch/Hell/Dunkel/Schwarz
js/seed.js            Standardkategorien, Demo-Daten
js/store.js, db.js    Zustand und IndexedDB
js/drive.js           Google Drive (Anmeldung, Datei lesen/schreiben)
js/syncdecision.js    Entscheidung beim Abgleich (rein, testbar)
js/sync.js            Abgleich mit Drive
js/ui-*.js, wizard.js, app.js   Oberfläche (ui-goals, ui-scheduled, ui-import neu in Phase 2)
tests/                Tests (node:test, ohne Abhängigkeiten)
```

Das Datenmodell (`accounts`, `groups`, `categories` mit `goal` `{type, amount, dueDate?}`, `transactions`, `budgets` je `YYYY-MM`, `scheduled` `{accountId, toAccountId, payee, categoryId, memo, amount, frequency, nextDate, anchorDay}`, `settings`) trägt eine Schema-Version (jetzt **2**); `migrate()` in `model.js` hebt ältere Daten und Sicherungen (Schema 1) an, ungültige Ziele werden verworfen. Eine Sicherung mit neuerem Schema lehnt die App ab.

## Tests

```
npm test        # oder: node --test tests/*.test.js
```

Braucht nur Node 20 oder neuer, keine Pakete. Geprüft werden Betrags- und Datumsformat, Zu verteilen, Rollover, Überzogen-Regel (Minus über mehrere Monate), Geld verschieben, Überweisungen, Splits, Eingabeprüfung, Sicherungsdatei, **Sparziele** (alle drei Arten, Aufrunden, Fälligkeitsmonat, «Alle Ziele füllen»), **Wiederholungen** (Monatsende, Schaltjahr, Jahreswechsel), Fälligkeit und Nachholen, **YNAB-Import** (Formate, Zeichensätze, Überweisungen, Splits, beide Modi, Kontrolle, API-JSON) und der Drive-Abgleich gegen eine nachgebaute Drive-Schnittstelle (Sichern, Laden, Konflikt, nie still überschreiben).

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


## Firebase-Login und gemeinsamer Abgleich

1. Firebase Konsole → Projekteinstellungen → Meine Apps → Web-App «Budget» → `firebaseConfig` in `js/firebase-config.js` eintragen (öffentlich, keine Geheimnisse).
2. Authentication: «E-Mail/Passwort» aktivieren, zwei Benutzer anlegen, Domain `novarion-desk.github.io` unter «Autorisierte Domains» ergänzen. Optional neue Registrierungen sperren.
3. `firestore.rules` (Block für `households`) in die Firestore-Regeln einfügen und veröffentlichen.
4. Beim ersten Login legt die App den Haushalt mit der E-Mail der zweiten Person an. Daten: `households/{id}` (Mitglieder) und `households/{id}/data/state` (gzip + Base64, Zeitstempel).

Abgleich wie bei Drive: lokal bleibt IndexedDB die Hauptablage (offline nutzbar). Änderungen werden nach 1.5 s hochgeladen, Änderungen der anderen Person laden automatisch (der alte Stand wird zwischengespeichert, «Vorherigen Stand wiederherstellen»). Haben beide offline geändert, fragt die App. Die Drive-Sicherung bleibt als zusätzliche Sicherung.
