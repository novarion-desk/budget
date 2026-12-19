# Changelog

## 3.57
- Hausrechner: «Notar» gibt es jetzt zweimal, «Notar Verkauf» und «Notar Kauf», je Standard CHF 2'500. Notar Kauf wird immer von den Eigenmitteln abgezogen. Die Anzeige «Möglicher Hauspreis aus den Eigenmitteln» ist weg. Das Feld «Kaufnebenkosten (%)» ist weg, denn Notar, Handänderungssteuer usw. werden schon einzeln erfasst. Alte gespeicherte Werte (auch «Kaufnebenkosten») werden ohne Fehler ignoriert. Cache `budget-v67`.

## 3.56
- Hausrechner: das Feld «Zielbetrag» heisst jetzt «Hauspreis». Dazu ein «Eigenmittel-Anteil» (Standard 20 %, änderbar): nötige Eigenmittel = Hauspreis × Anteil. Die App zeigt «Noch nötig» oder «Schon darüber» (Eigenmittel nach Steuern und Abzügen) und, umgekehrt, den möglichen Hauspreis aus den Eigenmitteln (Eigenmittel / Anteil). `requiredOwn` und `priceFromOwn` in `js/wealth.js`. Cache `budget-v66`.

## 3.55
- «Was kann ich mir leisten?»: Neues Feld «Jahreslohn». Daraus berechnet die App automatisch die mögliche Hypothek (Tragbarkeit höchstens 33 %, kalkulatorischer Zins 5 %, Unterhalt/Nebenkosten 1 % vom Kaufpreis, Amortisation auf 2/3 in 15 Jahren). Der Betrag steht im Feld Hypothek und lässt sich überschreiben; «Aus Jahreslohn berechnen» stellt ihn zurück. Die Tragbarkeit in % für die eingetragene Hypothek bleibt sichtbar. Zins, Grenze, Unterhalt und Jahre sind änderbar (`maxByIncome` in `houseCalc`). Cache `budget-v66`.

## 3.53
- «Was kann ich mir leisten?»: Bei Pensionskasse und 3. Säule zieht die App automatisch die Kapitalsteuer ab (Näherung für Mettmenstetten ZH, Zivilstand wählbar, beide Bezüge zusammengerechnet, Satz pro Zeile überschreibbar; `capitalTaxRate` in `js/wealth.js`). Neu: Verkaufskosten fürs Haus (2 % vom Hauswert), Notar 5'000, Umzug 10'000, Übergangsfinanzierung, Renovation und Handänderungssteuer in %. Alles wird von den Eigenmitteln abgezogen; ohne Grundstückgewinnsteuer (Ersatzbeschaffung). Cache `budget-v63`.

## 3.52
- Fix Depot: Bei einer Position gab man den Kurs pro Stück (z. B. 280.-) ins Feld «Wert» ein, und die App rechnete nie mit der Anzahl. Neu hat jede Position ein Feld «Kurs CHF / Stk.»: Anzahl × Kurs ergibt den Wert automatisch (12 × 280.- = 3360.-). Gibt man den Gesamtwert ein, zeigt die App den Kurs pro Stück. Rechenhilfe `posValue` in `js/depots.js`.
- «Was kann ich mir leisten?»: bei den Eigenmitteln gibt es eine freie Zeile «Eigener Betrag» zum Selbstausfüllen und ein Feld «Zielbetrag». Die App zeigt, was noch nötig ist oder wie weit du schon darüber bist (`targetGap` in `js/wealth.js`). Cache `budget-v62`.

## 3.51
- Seite «Vermögen»: neuer Abschnitt «Zusammensetzung» mit Umschalter Kreis, Balken und Liste. Konten (auch ausserhalb des Budgets), Depots, Haus, Pensionskasse, 3. Säule und weiteres Vermögen; Hypothek und Schulden stehen als Hinweis darunter, mit Nettovermögen. Ein Stück oder eine Zeile antippen zeigt die Posten dahinter.
- Umschalter «Depots»: Aufteilung der Depotpositionen nach Anlageklasse, Währung, Depot oder Gruppe (z. B. Kinder). Die Wahl wird auf dem Gerät gemerkt.
- Neu pro Position: Anlageklasse (Aktien, Obligationen, Fonds / ETF, Immobilien, Gold / Rohstoffe, Liquidität, Andere). Ohne Wahl schlägt die App sie aus dem Namen vor (Bond, Gold, ETF …). Optionales neues Feld `assetClass`, kein Schema- oder Sync-Umbau; ältere Geräte behalten es.
- Der Verlauf des Nettovermögens erscheint erst, wenn es mindestens zwei verschiedene Monatswerte gibt. Ringdiagramm neu in `js/charts.js`, Rechenteil in `js/wealthmix.js`. Cache `budget-v61`.

## 3.50
- ISIN und Börsen-Symbol pro Position selbst eintragen und ändern: im Bearbeiten-Fenster des Depots hat jede Position jetzt beschriftete Felder (Name, Anzahl, Wert CHF, Whg., ISIN, Börsen-Symbol, Gruppe, Notiz). Ändert man die ISIN, wird ein vorgeschlagenes Symbol geleert, damit neu gesucht wird.
- «Kurse aktualisieren»: pro Position eine klare Zeile, die Trefferauswahl ist lesbar (kurze Beschriftung, darunter Name, Börse, Währung, Typ, ISIN).
- Fix: Beträge sahen wie «Kästchen» aus, weil die Klasse `.pos` doppelt verwendet wurde (Depot-Zeile und Pluszahl). Depot-Zeilen heissen jetzt `.posrow`.
- Layout am Handy: Budget-Seite lief nach rechts über, Monatsleiste und Tabellen brechen jetzt um, breite Tabellen scrollen in ihrer Karte, Kopfzeile der Budget-Tabelle ist enger. Cache `budget-v60`.

## 3.49
- Kurse für Positionen ohne ISIN: «Kurse aktualisieren» (EODHD) sucht jetzt über den Namen (SIX bevorzugt, Währung der Position zählt) und zeigt pro Position die besten Treffer zur Bestätigung (Ticker, Name, Währung). Unsichere Treffer sind nicht vorangehakt, bei keinem Treffer trägst du die ISIN selbst ein. Erst nach «Weiter» werden Kurse geholt, und erst mit «Übernehmen» werden Ticker (und die ISIN des Treffers, falls gültig) an der Position gespeichert.
- Das Tageslimit kommt von EODHD (bei dir mehr als 20). Pro Lauf sind bis zu 300 Abrufe erlaubt, die App zählt mit und stoppt vor dem Limit.
- Der Worker (`worker/eodhd-proxy.js`) erlaubt jetzt Namen in der Suche. **Den neuen Code im Cloudflare-Worker einfügen und «Deploy» drücken**, sonst meldet die App «Dein Worker ist veraltet».
- Fix: Zwei Positionen mit derselben internen ID (z. B. «World (Vanguard …)» doppelt in einem Depot) gibt es nicht mehr. Beim Einlesen bekommt jede Position ihre eigene ID, beim Öffnen und bei «Kurse aktualisieren» werden bestehende Doppelte repariert, ohne dass Werte verloren gehen. Die Worker-Adresse wird jetzt mit dem Haushalt-Stand synchronisiert (`settings.eodWorker`), sie gilt also auf allen Geräten. Die Schlüssel (EODHD und Gemini) bleiben nur lokal und kommen weiter nicht in Firebase, Sicherung oder Export. Cache `budget-v59`.

## 3.48
- EODHD über einen eigenen Vermittler: Der Browser darf eodhd.com meist nicht direkt abfragen (Meldung «EODHD nicht erreichbar … der Browser blockiert den Abruf»). Neu gibt es unter Einstellungen → Aktienkurse (EODHD) → «Schlüssel ändern» das Feld «Worker-Adresse». Ist sie gesetzt, gehen die Abrufe über deinen eigenen Cloudflare-Worker.
- Der Worker (`worker/eodhd-proxy.js`, Anleitung `worker/README.md`) leitet nur drei Pfade weiter (Suche, Tageskurse, Verbrauch), nur GET, nur von deiner GitHub-Pages-Adresse (Variable `ALLOWED_ORIGIN`). Der Schlüssel reist im Header, nie in der Adresse, und wird nicht gespeichert. Ohne Worker-Adresse bleibt alles wie bisher. Cache `budget-v58`.

## 3.47
- Konto bearbeiten: «Im Budget» lässt sich jetzt auch mit Buchungen ändern. Ein Konto ausserhalb des Budgets (z. B. «Sparen») zählt weiter im Vermögen, aber nicht bei «Zu verteilen» und «Verfügbar». Vor dem Umstellen zeigt die App, wie sich «Zu verteilen» ändert (vorher → nachher).
- Beträge und Kontostände bleiben gleich, nur die Kategorie der Buchungen ändert sich. Überweisungen zu Budget-Konten werden beim Wegnehmen zu einer Ausgabe in einer Kategorie deiner Wahl (z. B. «Sparen»). Rückgängig geht. Konten mit Split-Buchungen lassen sich nicht umstellen. Cache `budget-v57`.

## 3.46
- Fix «Kontostand korrigieren»: Die Korrektur geht jetzt standardmässig nach «Zu verteilen» (Einnahme-Kategorie). Mehr Geld als gebucht erhöht «Zu verteilen», fehlendes Geld senkt es. Vorher landete der Betrag in der Kategorie «Nicht erfasst», dort stieg nur «Verfügbar», und «Zu verteilen» blieb gleich. Wer will, wählt weiter eine Kategorie.
- Alte Korrekturen: Liegen Korrekturbuchungen in «Nicht erfasst», zeigt die Budget-Seite einen Knopf «Nach Zu verteilen verschieben». Nur die Kategorie der Buchung wechselt, nichts wird gelöscht, Rückgängig geht. Das gilt auch für Korrekturen aus dem Start-Budget-Import (Aktualisieren). Cache `budget-v56`.

## 3.45
- Unterpunkte pro Kategorie (z. B. Transport: Benzin, Zug): In der Budget-Tabelle Kategorie antippen, «Unterpunkte», ein Name pro Zeile. Beim Erfassen erscheint «Unterpunkt» zur Auswahl (optional). In der Tabelle klappst du «Unterpunkte» unter der Kategorie auf und siehst die Summe pro Unterpunkt im Monat. Das Budget bleibt pro Kategorie. In der Buchungsliste steht «Kategorie › Unterpunkt».
- Nur eine Beschriftung, kein Schema-Umbau: ältere Stände und andere Geräte bleiben kompatibel. Bei Split-Buchungen, Bank- und KI-Import gibt es noch keinen Unterpunkt; wechselt die Kategorie, fällt er weg. Berichte rechnen weiter pro Kategorie. Auf der Depot-Seite sind die Positionen eines Depots (bzw. einer Gruppe) beim Öffnen immer zugeklappt: sichtbar sind nur Name, Betrag und Prozent, Aufklappen per Tipp. Cache `budget-v55`.

## 3.44
- Tipp auf «Verfügbar» einer Kategorie: neuen Betrag eintippen. Die App rechnet die Differenz aus und ändert die Zuteilung des laufenden Monats um genau diesen Betrag. «Zu verteilen» sinkt oder steigt um dasselbe, Kontostände und Gesamtgeld bleiben gleich, es entsteht keine Buchung. Reicht «Zu verteilen» nicht, kommt vorher eine Warnung. Rückgängig geht. «Geld verschieben» ist weiter im selben Fenster erreichbar.
- Hinweis im Fenster: Stimmt das Gesamtgeld nicht mit der Bank, beim Konto «Kontostand korrigieren» wählen.
- «Reicht es bis Monatsende?» ist jetzt eine Zeile (antippen für Details) und sitzt unter der Budget-Tabelle. Das Kategorie-Menü (Umbenennen, Favorit …) öffnet jetzt direkt unter der angetippten Zeile, die Zeile bleibt an ihrem Platz, ein zweiter Tipp darauf schliesst das Menü wieder. Cache `budget-v54`.

## 3.43
- Aktienkurse über EODHD: In den Einstellungen gibst du einen eigenen, kostenlosen EODHD-Schlüssel ein (bleibt nur auf diesem Gerät). «Kurse aktualisieren» sucht dann über die ISIN den Ticker (wird gemerkt) und holt den letzten Schlusskurs. Der Gratis-Plan erlaubt 20 Abrufe pro Tag, die App nutzt höchstens 15, die ältesten Kurse zuerst; der Rest folgt am nächsten Tag. Unklare Währung wird als «Währung prüfen» angezeigt und nicht vorangehakt.
- «Verbindung testen» zeigt den heutigen Verbrauch. Ohne Schlüssel bleibt die KI-Suche. Gesendet werden nur ISIN und Schlüssel. Cache `budget-v53`.

## 3.42.0 – Start-Budget-Import: pro Zeile entscheiden (2026-12-12)

- Im KI-Import «Start-Budget» wählst du pro Zeile **Neu anlegen**, **Aktualisieren** oder **Nichts tun**. Bei bestehenden Konten und Kategorien steht «Heute X, neu Y» daneben.
- **Aktualisieren** bucht bei einem Konto die Differenz zum genannten Saldo als «Korrektur Kontostand» (Kategorie «Nicht erfasst», Rückgängig möglich) und ersetzt bei einer Kategorie die Zuteilung des laufenden Monats. Steht im Text kein Saldo oder Betrag, bleibt der Wert unverändert.
- Vorgabe: Neues wird angelegt, bestehende Konten bleiben, bestehende Kategorien werden nur aktualisiert, wenn der Betrag abweicht. Gelöscht wird nie etwas. Cache `budget-v52`.

## 3.41.0 – Automatische Sicherung und Erinnerung (2026-12-12)

- **Täglich automatisch in Google Drive sichern** (Einstellungen → Sicherung, vorgeschaltet an): Nach einer Änderung höchstens eine Sicherung pro Kalendertag, als eigene Datei «budget-auto-…json» im Ordner «Budget Backups». Nur wenn Drive verbunden und ohne Anmeldefenster möglich ist; sonst wird nichts gesendet. Die Datei kannst du wie jede Sicherung wiederherstellen. Die Abgleich-Datei bleibt wie bisher.
- **Erinnerung «Zeit für eine Sicherung»** auf der Budget-Seite, wenn die letzte Sicherung (Drive, Abgleich oder JSON-Datei) älter ist als eingestellt (7, 14 oder 30 Tage, Vorgabe 14, oder aus). Mit Knöpfen «In Google Drive sichern» und «JSON herunterladen».
- Die Einstellungen gelten pro Gerät. Alte automatische Dateien werden nicht gelöscht. Cache `budget-v51`.

## 3.40.0 – Hausrechner: Nebenkosten und Tragbarkeit (2026-12-12)

- **Kaufnebenkosten** (Vorgabe 4 %, einstellbar): werden aus Eigenmitteln bezahlt, der mögliche Kaufpreis ist (Eigenmittel + Hypothek) geteilt durch (1 + Nebenkosten). «Maximal (80 %)» rechnet die Nebenkosten mit ein.
- **Tragbarkeit** (Faustregel, mit Bruttoeinkommen): kalkulatorischer Zins 5 % auf die Hypothek, Unterhalt 1 % vom Preis, Amortisation auf zwei Drittel des Preises in 15 Jahren; die jährlichen Kosten sollen höchstens ein Drittel des Einkommens sein. Zeigt Kosten pro Jahr und Monat, die Quote und das nötige Einkommen. Alle Annahmen sind änderbar.
- Weitere Warnungen: Eigenmittel decken die Nebenkosten nicht; Tragbarkeit über 33 %. Alles klar als Faustregel gekennzeichnet, ändert nichts im Budget. Cache `budget-v50`.

## 3.39.0 – Hausrechner: Hypothek abziehen (2026-12-12)

- Beim Posten «Haus» im Rechner «Was kann ich mir leisten?» gibt es den Schalter **«Hypothek abziehen»**: Dann zählt Hauswert minus bestehende Hypothek (alle Tranchen zusammen, vorbelegt) als Eigenmittel. Hauswert und Hypothek sind frei änderbar, zum Beispiel für einen erwarteten Verkaufspreis. Ohne Schalter zählt der volle Betrag wie bisher. Cache `budget-v49`.

## 3.38.0 – Was kann ich mir leisten? (2026-12-12)

- **Hausrechner** auf der Vermögensseite («Was kann ich mir leisten?», Adresse `#haus`): Pro Konto, Depot, PK, 3. Säule oder anderes Vermögen ein Haken «einsetzen» und ein Betrag, voreingestellt mit dem aktuellen Wert und frei änderbar (z. B. «von der PK nehme ich 100'000»). Dazu die Hypothek. Ergebnis: Eigenmittel plus Hypothek = möglicher Kaufpreis, mit Belehnung in Prozent.
- «Maximal (80 % Belehnung)» setzt die Hypothek auf das 4-Fache der Eigenmittel. Warnungen: Belehnung über 80 %, und weniger als 10 % des Preises aus eigenen Mitteln ohne PK/3. Säule (übliche Bankregeln, Faustregeln).
- Reine Rechnung: ändert nichts im Budget und in den Daten. Die Eingaben merkt sich nur dieses Gerät. Cache `budget-v48`.

## 3.37.0 – Kontostand korrigieren, Abgleich-Erinnerung (2026-12-12)

- **«Kontostand korrigieren»** (Kontoseite und im Abgleichen-Fenster): echten Kontostand eingeben, die App bucht die Differenz als «Korrektur Kontostand» von heute. Auf Budget-Konten mit Kategorie, Vorgabe «Nicht erfasst» (Gruppe «Korrekturen», wird beim ersten Mal angelegt), damit das Budget stimmt. Rückgängig wie sonst.
- **Erinnerung «Zeit, die Konten abzugleichen»** auf Budget- und Konten-Seite, Vorgabe alle 6 Monate (Einstellungen: 3, 6, 12 Monate oder aus), «In 2 Wochen erinnern». Der Abgleich zählt als erledigt nach einer Korrektur oder wenn der Bankstand mit den Haken übereinstimmt.
- Daten: nur zusätzliche Felder in den Einstellungen (`reconcileMonths`, `reconciledAt`, `reconcileSnooze`), Schema bleibt 2. Cache `budget-v47`.

## 3.36.0 – Depot-Import per Text, Währung pro Aktie (2026-12-12)

- **«Text einfügen»** im Depot-Dialog: Positionen aus E-Banking, PDF oder Excel einfügen. Tabellen mit Tabulator oder Semikolon und Kopfzeile (Name, ISIN, Anzahl, Währung, Wert) werden ohne KI gelesen, sonst geht der Text nur auf Knopfdruck an Gemini (mit Zustimmungsfenster).
- **Vorschlagsliste** für Text und Screenshot: Haken, Währung und Wert änderbar, gespeichert wird erst mit «Übernehmen» und «Speichern».
- **Währung pro Position** wird gelesen (Spalte oder Bild), nie auf CHF geraten. Fremdwährungen werden mit EZB-Kurs in CHF umgerechnet. Ist die Währung nicht lesbar oder nur aus der ISIN geschätzt, steht «Währung prüfen» und die Zeile ist nicht vorangehakt.
- Kurs-Vorschlag: weicht die Währung der KI von der Position ab, wird «Währung prüfen» gezeigt und die Zeile nicht vorangehakt. Cache `budget-v46`.

## 3.35.1 – KI-Modelle repariert (2026-12-12)

- **Behoben:** Google hat «gemini-2.5-flash-lite» für neue Nutzer abgeschaltet, deshalb lieferten alle KI-Funktionen (z. B. «Kurse aktualisieren») nichts. Die App holt die Modellliste jetzt bei Google (alle 1000 Einträge) und nimmt nur Modelle, die `generateContent` können: neue Flash-Lite zuerst, dann Flash (ab Version 3, wie im SEK Planer). Feste alte Namen und «-latest»-Alias sind entfernt, nur eine neue Notliste (3.5/3.1) greift, wenn die Liste nicht ladbar ist.
- Ein zurückgezogenes Modell («no longer available», auch bei Status 400/403/404) führt zum nächsten Modell, die Liste wird dann neu geholt. Eine veraltete eigene Modellwahl wird übersprungen.
- Die Fehlermeldung nennt alle versuchten Modelle. Gilt für alle KI-Funktionen. Cache `budget-v46`.

## 3.35.0 – Kurse reparieren, Währung in CHF (2026-12-12)

- **«Kurse aktualisieren»**: Meldet Google ein Limit, zeigt die App jetzt Googles echte Meldung (statt nur «KI-Limit erreicht»). Es werden höchstens 4 schnelle Modelle versucht (kein Pro mehr in der Auto-Kette).
- **Fallback ohne Websuche**: Klappt die Google-Suche nicht (z. B. Kontingent 0 beim kostenlosen Schlüssel), fragt die App das Wissen der KI. Diese Kurse sind als «evtl. veraltet» markiert und standardmässig nicht angehakt.
- **Währung pro Aktie**: Kurs wird in der Währung der Aktie gelesen und mit dem aktuellen EZB-Kurs (frankfurter.dev, ohne Schlüssel) in CHF umgerechnet. Kurs und Datum stehen in der Liste, der Wert ist von Hand überschreibbar. Gespeichert wird erst mit «Übernehmen». Gesendet werden nur Name, ISIN, Währung, nie Mengen oder Werte.
- Knopf «Nach Währung» auf der Depots-Seite entfernt. Cache `budget-v44`.

## 3.34.0 – Vermögen (2026-12-12)

- **Neue Seite «Vermögen»** (Konten-Seite → «Vermögen», Mehr → Vermögen): Nettovermögen = Aktiven minus Passiven. Aktiven: Konten, Depots, Haus/Immobilie, Pensionskasse, 3. Säule, weiteres Vermögen (je mehrere Posten möglich). Passiven: Hypothek (mehrere Tranchen, mit Zinssatz und Fälligkeit) und andere Schulden.
- Wert von Hand mit «Stand per», jeder Stand kommt in den Verlauf; darunter Diagramm «Nettovermögen» der letzten 12 Monate und Tabelle.
- **Ausweis mit KI einlesen** (PK-Ausweis, 3a, Hypothekarvertrag): füllt das Formular vor, gespeichert wird erst mit «Speichern». Zustimmungsfenster vor dem ersten Senden, das Bild wird nicht gespeichert.
- Daten: neues Feld `assets` im Stand (additiv, Schema bleibt 2); Sicherung und Wiederherstellung kennen es. Cache `budget-v43`.

## 3.33.0 – Depots ausgebaut: ISIN, Gruppen, Umschalter, Kurse per KI (2026-12-12)

- **Pro Position** ISIN (mit Prüfziffer-Hinweis), Notiz, Gruppe (frei, z. B. «Kinder») und Währung. Neue optionale Felder in den Positionen, alte Stände bleiben gültig. Beim Screenshot-Import bleiben Gruppe und Notiz bei gleichen Positionen erhalten, die ISIN wird mitgelesen, wenn sie sichtbar ist.
- **Seite «Depots»:** Umschalter «Nach Depot / Nach Gruppe / Nach Währung» mit Anteil in Prozent und aufklappbaren Positionen, dazu Ein-Klick-Chips pro Gruppe (nur «Kinder» zeigen, «Ohne Gruppe» oder «Alle»).
- **Kurse aktualisieren (KI):** Knopf auf der Depots-Seite (alle) und im Depot (🔄 Kurse). Gemini sucht per Google-Websuche pro ISIN den Kurs; du siehst zuerst einen Vorschlag mit Kurs, Datum, Quelle und «unsicher»-Markierung, kannst Werte ändern und bestätigst selbst. Nie automatisch gespeichert, klar als KI-Schätzung gekennzeichnet. An Google gehen nur Name, ISIN und Währung, nie Anzahl oder Werte. Fremdwährungen nur mit CHF-Kurs der KI (ungefähr). Cache `budget-v42`.

## 3.32.0 – Schnitt, Abgleichen-Haken, Kassenzettel-Foto (2026-12-12)

- **Schnitt** (Budget-Seite, Knopf «Schnitt»): durchschnittliche Monatsausgaben pro Kategorie der letzten 3, 6 oder 12 Monate (Monate vor der ersten Buchung zählen nicht), als Vorschlag auf CHF 5 aufgerundet. Einzeln anpassen und abhaken, gesetzt wird erst mit «Übernehmen», mit Rückgängig.
- **Abgleichen-Haken:** pro Buchung «Abgeglichen (stimmt mit dem Kontoauszug)», Anzeige ✓ in der Liste. Auf der Kontoseite Knopf «Abgleichen»: Kontostand laut Bank eingeben, Buchungen abhaken, die Differenz zur Bank wird live gezeigt. Buchungen aus dem Bank-Import sind gleich abgeglichen. Neues optionales Feld `cleared` an Buchungen (wird nur gesetzt, wenn abgeglichen).
- **Kassenzettel-Foto:** in der Buchung «📎 Kassenzettel-Foto» (Kamera oder Galerie), verkleinert, Anzeige 📎 in der Liste. Das Foto bleibt nur auf diesem Gerät (IndexedDB), nie in Sicherung, Abgleich oder Export. Cache `budget-v41`.

## 3.30.0 – Berichte antippen, Shortcut, Stichwörter, Gemini-Fallback, Depots sichtbar (2026-12-12)

- **Bericht → Buchungen:** Tippe auf eine Kategorie im Diagramm, dann «Buchungen anzeigen»: die Buchungsliste zeigt genau diese Kategorie im gewählten Zeitraum (mit Summe).
- **Shortcut:** App-Symbol lange drücken → «Buchung erfassen» (Android), oder der Link `…/#neu` (iPhone-Kurzbefehl). Unter Einstellungen «Link kopieren».
- **Stichwörter:** `#Ferien` in der Notiz einer Buchung; Chips zum Antippen im Erfassen-Fenster, Filter «Stichwort» in der Buchungsliste und Bericht «Stichwörter» (Ausgaben pro Stichwort, antippen zeigt die Buchungen). Kein neues Datenfeld, geht auch auf älteren Geräten.
- **Gemini:** «auto» holt die Modellliste von Google, probiert das schnellste Modell (lite) zuerst und nimmt bei «nicht gefunden», Limit oder Überlastung das nächste. Das zuletzt funktionierende wird gemerkt.
- **Depots besser auffindbar:** eigene Seite «Depots» (Mehr → Depots und Portfolios, Knopf «Depots» auf der Konten-Seite), Depot-Bereich auf der Konten-Seite weiter oben.
- **Design:** Kopfzeile der Seiten bricht auf schmalen Handys sauber um (Berichte: Knöpfe unter dem Titel). Cache `budget-v39`.

## 3.26.0 – Depots und Gesamtübersicht (2026-12-12)

- **Depots / Portfolios** (Konten-Seite → «+ Depot»): Name, Bank, Positionen (Name, Anzahl, Wert) oder nur ein Gesamtwert von Hand («Stand per» Datum). Jeder gespeicherte Stand wird im Verlauf festgehalten. Depots liegen ausserhalb des Budgets, Wertänderungen verändern «Zu verteilen» nicht.
- **Screenshot mit KI einlesen**: Bild des Depots wählen, die KI liest Positionen, Anzahl und Wert. Du siehst die Liste zuerst, kannst jede Zeile ändern, gespeichert wird erst mit «Speichern». Zustimmungsfenster vor dem ersten Senden, der Screenshot wird nicht gespeichert.
- **Gesamtübersicht** auf der Konten-Seite (Konten + Depots) und Bericht **Gesamtvermögen** mit Verlauf pro Monatsende.
- Daten: neues Feld `depots` im Stand (additiv, Schema bleibt 2). Sicherung, Abgleich und Wiederherstellung kennen Depots. Cache `budget-v35`.

## 3.25.0 – Englisch (2026-12-12)

- **Sprache DE/EN**: kleiner Schalter oben (links, am Laptop rechts) und unter Einstellungen → Darstellung. Deutsch bleibt Standard, die Wahl wird pro Gerät gespeichert.
- Übersetzt sind die Hauptoberfläche (Navigation, Budget, Konten, Buchungen, Berichte, Einstellungen, Meldungen, Monate). Lange Hilfetexte sind grösstenteils übersetzt, einzelne Texte bleiben noch Deutsch. Cache `budget-v34`.

## 3.24.0 – Bank-Import (2026-12-12)

- **Kontoauszug importieren** (Einstellungen und Konten-Seite): CSV (PostFinance, UBS, Raiffeisen, ZKB und ähnliche; Datum, Text, Betrag oder Belastung/Gutschrift, Metazeilen vor der Kopfzeile werden übersprungen) und **camt.053 (XML)**.
- Die Kategorie wird aus deinen früheren Buchungen vorgeschlagen, Einnahmen kommen als «Einnahme», bereits vorhandene Buchungen (gleiches Konto, Datum, Betrag, Empfänger) sind nicht angehakt. Gleiche Prüfliste wie beim KI-Import: einzeln anpassen, erst bei «Übernehmen» gespeichert, mit Rückgängig. Die Datei bleibt auf dem Gerät. Cache `budget-v32`.

## 3.23.0 – Prognose «Reicht es bis Monatsende?» (2026-12-12)

- **Budget-Seite (laufender Monat):** Karte «Reicht es bis Monatsende?» mit Ja/Knapp und der erwarteten Reserve auf den Budget-Konten. Pro Kategorie: Verfügbar gegen erwartete Ausgaben bis Monatsende, bei knappen Kategorien «reicht bis ca. 17.12.».
- Erwartet = noch geplante Buchungen + bei variablen Kategorien das bisherige Tempo. Kategorien mit monatlicher Vorlage oder nur einer Ausgabe im Monat (z. B. Miete) werden nicht hochgerechnet. Tempo wird erst ab dem 5. Tag geschätzt. Cache `budget-v31`.

## 3.22.0 – KI-Import (2026-12-12)

- **Einstellungen → «Mit KI importieren»** mit zwei Fenstern, ohne Schlüssel (wie im SEK Planer): «Prompt kopieren», in eine KI deiner Wahl einfügen (mit deinen Zahlen), die JSON-Antwort ins Feld einfügen, «Prüfen».
- **Start-Budget importieren:** Konten (mit Saldo, im Budget oder nicht), Gruppen, Kategorien und Monatsbeträge. Bestehende Namen werden nicht doppelt angelegt.
- **Buchungen importieren:** Datum, Betrag, Empfänger, Kategorie, Konto; Kategorien und Konten der KI werden auf deine bestehenden abgebildet, Doppelte (gleiches Datum, Betrag, Empfänger) sind nicht angehakt, fehlerhafte Zeilen rot.
- Die Antwort wird streng geprüft (auch mit Text oder ```json-Block drumherum), du kannst jede Zeile einzeln anpassen oder abwählen. Gespeichert wird erst bei «Übernehmen», mit Rückgängig. Cache `budget-v30`.

## 3.21.0 – Standard-Konto pro Kategorie und Konten-Abgleich (2026-12-12)

- **Standard-Konto pro Kategorie** (Knopf «Konto» im Budget bei der gewählten Kategorie, 🏦 unter Mehr → Kategorien). Vorgabe ist das Hauptkonto. Wählst du beim Erfassen die Kategorie, springt das Konto darauf (solange du das Konto nicht selbst gewählt hast).
- **Abgleich der Konten** (Konten-Seite, ab zwei Budget-Konten): pro Konto «Ist drauf» (Kontostand) gegen «Sollte drauf sein» (Summe von «Verfügbar» der Kategorien dieses Kontos, «Zu verteilen» beim Hauptkonto) mit Differenz und Hinweis «es fehlen CHF …». Das Budget bleibt ein grosser Topf. Überweisungen (auch geplant) gab es schon. Cache `budget-v29`.

## 3.20.0 – Untere Leiste wie im Design «Himmel» (2026-12-12)

- **Untere Leiste auf dem Handy** wie im Design: Budget und Konten links, grosser runder blauer **«+»** in der Mitte (ragt über die Leiste), Berichte und Mehr rechts. Aktiver Punkt blau und fett. Der alte «+»-Knopf unten rechts entfällt. «Buchungen» steckt unter Konten («Alle Buchungen») und unter Mehr. Am Laptop bleibt die Seitenleiste. Cache `budget-v28`.

## 3.19.0 – KI-Erfassung schneller (2026-12-12)

- **«Mit KI ausfüllen» ist deutlich schneller**: Die App stellt das lange Nachdenken des Modells ab (je nach Modell `thinkingLevel minimal` oder `thinkingBudget 0`, sonst wie bisher), begrenzt die Antwortlänge, und Fotos werden auf 1024 px verkleinert (vorher 1600 px). Das gilt auch für die KI-Suche.
- Beim Auslesen läuft ein Balken mit Sekundenzähler, danach steht «Erkannt in x.x s». Cache `budget-v27`.

## 3.18.0 – Favoriten-Button, Änderungstexte, Änderungsliste (2026-12-12)

- **Favoriten** sind eigene, gut sichtbare Knöpfe: Betrag eintippen, auf den Favoriten tippen, sofort gespeichert. Ohne Betrag sagt die App, dass zuerst der Betrag nötig ist.
- **↶ / ↷** zeigen kurz, was zurückgenommen oder wiederholt wurde («Rückgängig: Buchung «Migros» (-23.40) hinzugefügt»).
- **Einstellungen → Letzte Änderungen**: Liste der letzten Änderungen, jede einzeln rückgängig machbar, ohne die späteren zu verlieren. Die Liste gilt, bis die App neu geladen wird. Cache `budget-v26`.

## 3.17.0 – Kategorie lernen (2026-12-11)

- **Die App lernt die Kategorie zum Empfänger** aus deinen Buchungen und geplanten Buchungen: gleicher Empfänger (auch «MIGROS ZUERICH 4382» ≈ «Migros»), gleiches Anfangswort («Migros Basel»), die häufigste Kategorie gewinnt, bei Gleichstand die jüngste. Gilt für Ausgaben und für Einnahmen (auch «Lohn»). Unter der Kategorie steht «Vorschlag aus 3 früheren Buchungen». Wählst du selbst eine Kategorie, bleibt sie. Cache `budget-v25`.

## 3.16.0 – KI Teil 2: Fragen, Rückblick, Suche (2026-12-11)

- **«✨ Frag dein Budget»** (Berichte): kleiner Chat, die KI antwortet mit deinen Zahlen. Gesendet wird nur eine Zusammenfassung (Monatssummen pro Kategorie der letzten 12 Monate, Kontostände), keine Buchungen, keine Empfänger. «Was wird gesendet?» zeigt sie vorher an.
- **«✨ Rückblick»** (Berichte): Monatsrückblick mit Vergleich zu den Vormonaten und Spartipps.
- **«✨ KI-Suche»** (Buchungen): «alles fürs Auto im Oktober» setzt die Filter der Buchungsliste (Kategorie, Konto, Monat, Art, Suchtext). Cache `budget-v24`.

## 3.15.0 – Einstellungen (2026-12-11)

- **Zahnrad ⚙** oben auf jeder Seite (und neben der Wolke am Laptop) öffnet die neue Seite **Einstellungen**: KI-Assistent und Schlüssel, Anmeldung und Abgleich, Drive, Sicherung, Darstellung, Daten und ein Hinweis zur Lohn-Regel. Auch unter Mehr → «Einstellungen». Mehr enthält jetzt nur noch Kategorien, Konten, Geplantes, Einrichtungsassistent und YNAB-Import. Die Wolke führt zu den Einstellungen. Cache `budget-v23`.

## 3.14.0 – Automatischer Abgleich bei jeder Anmeldung (2026-12-11)

- **Wer sich mit seinem Konto anmeldet, gleicht überall automatisch ab.** Beim ersten Anmelden legt die App still einen Haushalt nur für dich an (oder nimmt den bestehenden). Handy und Laptop mit derselben E-Mail zeigen dieselben Daten, ohne Pop-up und ohne «Haushalt anlegen».
- **Partnerin / Partner hinzufügen** ist jetzt optional unter Mehr → «Anmeldung und Abgleich». Cache `budget-v22`.

## 3.13.0 – KI-Assistent, Teil 1: Erfassen (2026-12-11)

- **Mehr → «KI-Assistent»:** eigenen Gemini-Schlüssel eingeben (nur auf diesem Gerät, nie in Sicherung, Export oder Abgleich), «Testen», «Entfernen», Modell änderbar.
- **«✨ Mit KI ausfüllen»** in der neuen Buchung: Foto vom Kassenzettel, Text («gestern 23.40 Migros») oder Sprache. Die KI füllt Art, Betrag, Empfänger, Datum und Kategorie (inkl. «Lohn»), du prüfst und speicherst. Vor der ersten Nutzung steht, was an Google geht (Text oder Foto und die Kategorienamen). Cache `budget-v21`.

## 3.12.0 – Lohn zählt für den Folgemonat (2026-12-11)

- **Neue Einnahme-Art «Lohn»** in der Kategorie-Auswahl (neben «Einnahme»). Ein Betrag mit «Lohn» erscheint immer im **Folgemonat** bei «Zu verteilen» (z. B. Lohn vom 25. Dezember im Januar). «Einnahme» und Beträge direkt auf eine Kategorie zählen wie bisher für den laufenden Monat. Das Konto-Saldo ändert sich nicht.
- In der Buchungsliste steht bei Lohn «Lohn → Januar 2027». Wiederkehrende Buchungen mit «Lohn» funktionieren ebenso. Cache `budget-v20`.

## 3.11.0 – Sicherung (2026-12-11)

- **Neuer Bereich «Sicherung»** unter Mehr: «In Google Drive sichern» (eigene Datei mit Datum im Namen, die Abgleich-Datei bleibt unberührt), «Aus Google Drive wiederherstellen» (Liste der Sicherungen), «JSON herunterladen», «JSON hochladen und wiederherstellen».
- **Wiederherstellen mit Unterschiedsliste:** Du siehst, was sich gegenüber der Sicherung unterscheidet (Buchungen, Konten, Gruppen, Kategorien, Budget-Zuweisungen), und kannst alles ersetzen oder nur einzelne Punkte übernehmen. Danach hilft ↶. Cache `budget-v19`.

## 3.10.0 – Vorwärts, Pop-ups schliessen (2026-12-11)

- **Vorwärts-Knopf ↷** (auch Strg+Y) neben «Rückgängig».
- **Tipp neben ein Fenster schliesst es.** Fenster mit Eingabe speichern dabei wie bisher (wenn gültig), Auswahl- und Rückfrage-Fenster schliessen nur. Cache `budget-v18`.

## 3.9.0 – Gruppe, Rückgängig, Vormonat-Auswahl, Auto-Speichern (2026-12-11)

- **«+ Gruppe hinzufügen»** im Budget.
- **Rückgängig:** Knopf ↶ oben rechts (und Strg+Z) nimmt die letzte Änderung zurück, bis zu 30 Schritte; nach Löschen und «Vormonat holen» erscheint «Rückgängig» auch als Hinweis.
- **Vormonat holen:** Liste aller Kategorien mit Zugewiesen, Aktivität und Verfügbar des Vormonats; alle sind vorgewählt, einzelne lassen sich abwählen.
- **Dialoge speichern automatisch**, wenn man daneben tippt oder zurückwischt (sofern die Eingabe gültig ist). «Abbrechen» verwirft.
- **Fix:** Umbenennen speicherte nicht (Formular im Eingabedialog wurde nicht abgefangen). Cache `budget-v17`.

## 3.8.0 – Monate wischen, kein Haushalt-Pop-up (2026-12-11)

- **Monate im Budget per Wischen** wechseln (nach links = Folgemonat, nach rechts = Vormonat); die Pfeile bleiben. Wischen in Eingabefeldern und Dialogen wird ignoriert.
- **Kein Pop-up «Gemeinsamer Haushalt» mehr.** Ohne Haushalt läuft die App lokal weiter (nichts geht verloren). Den Haushalt legt man bei Bedarf unter Mehr → «Anmeldung und Abgleich» → «Haushalt anlegen» an. Cache `budget-v16`.

## 3.7.0 – Budgetposten verwalten, «für immer» (2026-12-11)

- **Neue Ausgabe:** Die Kategorie-Auswahl ist immer sichtbar (zusätzlich zu den Favoriten-Knöpfen); «Wiederholen» steht direkt unter dem Datum.
- **Budgetposten im Budget verwalten:** Tipp auf eine Kategorie zeigt Umbenennen, Favorit, Ziel, Löschen; «+ Kategorie hinzufügen» unter der Tabelle.
- **Löschen:** Die Zuweisungen der Kategorie fallen weg, der Rest geht zurück in «Zu verteilen»; Buchungen und geplante Buchungen wandern in eine gewählte Kategorie.
- **Betrag in einer Kategorie:** Nach der Eingabe die Wahl «Nur dieser Monat» oder «Für alle kommenden Monate» (Automatik, wird beim Öffnen und beim Blättern in neue Monate eingetragen; ein Monat mit 0 wird übersprungen; «Automatik beenden» möglich). Cache `budget-v15`.

## 3.6.0 – Suche, Filter, kompaktes Budget (2026-12-11)

- **Suche und Filter** unter Buchungen: Suche nach Empfänger, Notiz, Kategorie, Konto, Betrag oder Datum (mehrere Wörter), zusätzlich Art (Ausgaben, Einnahmen, Überweisungen, nur vorgemerkte), Anzahl Treffer und Summe, «Filter zurücksetzen».
- **Budget-Tabelle am Handy kompakter** (kleinere Zeilen und Felder, mehr Kategorien auf einen Blick), Knopf «Vormonat holen».
- Der feste «+»-Knopf ist auf jedem Bildschirm am Handy sichtbar (geprüft). Cache `budget-v14`.

## 3.5.0 – Kategorien, Vormonat, Wiederholen (2026-12-11)

- **Kategorien löschen:** auch mit Buchungen; alles (Buchungen, Splits, Zuweisungen, geplante Buchungen) wandert in eine gewählte andere Kategorie.
- **Favoriten stehen oben:** als Gruppe «★ Favoriten» im Budget und zuoberst in der Kategorie-Auswahl.
- **Vom Vormonat übernehmen** (Budget, neben dem Monat): Budget des Vormonats oder effektive Ausgaben des Vormonats.
- **Kategorie geändert:** Rückfrage, ob das auch für zukünftige/vorgemerkte Buchungen und Vorlagen desselben Empfängers in der alten Kategorie gilt.
- **Zukunftsausgabe → Sparziel:** Bei einer Ausgabe in einem späteren Monat fragt die App, ob ein Sparziel «bis Datum» angelegt werden soll, das auf Monate zurückrechnet.
- **Wiederholen:** Auswahl statt Schalter (täglich, wöchentlich, alle 2/4 Wochen, monatlich, alle 2/3/4/6 Monate, jährlich, alle 2 Jahre).
- **Fällige geplante Buchungen** werden beim Öffnen der App automatisch verbucht (nur Vorlagen mit Fehlern, z. B. fehlende Kategorie, bleiben zur Prüfung). Cache `budget-v13`.

## 3.4.1 – Updates kommen sicher an (2026-12-11)

- Service Worker holt Dateien immer frisch (kein Zwischenspeicher des Browsers), lädt nach einem Update einmal neu und prüft beim Start auf eine neue Version. Version in «Mehr» angezeigt. Cache `budget-v12`.

## 3.4.0 – Registrieren in der App (2026-12-11)

- Im Login: «Neu registrieren» (E-Mail, Passwort zweimal). Der Haushalt schlägt als zweite Person kevin.bregger@gmail.com vor (änderbar). Zugriff auf die Daten haben nur die zwei Adressen des Haushalts (Firestore-Regeln). Cache `budget-v11`.

## 3.3.0 – Schnell erfassen, Konten, Cloud-Login (2026-12-11)

- **Schnell erfassen:** Betrag zuerst mit Fokus, Favoriten-Kategorien (★ unter Mehr → Kategorien, sonst die meistgenutzten) als Ein-Tipp-Knöpfe; Tipp auf Favorit speichert sofort, wenn der Betrag steht. Hinweis, wenn eine Kategorie dadurch überzogen wird. Schalter «Jeden Monat wiederholen».
- **Konten:** Gesamtübersicht, wählbares Hauptkonto (Standard beim Erfassen).
- **Zukunftsdatum:** Buchungen nach heute sind «vorgemerkt» und zählen erst am Datum zum Kontostand.
- **Firebase-Login und Abgleich** für zwei Personen (E-Mail/Passwort, Firestore `households/{id}`), mit `firestore.rules`. Aktiv, sobald `js/firebase-config.js` ausgefüllt ist. Firebase-SDK lokal gebündelt (`js/vendor/firebase.js`, offline nutzbar). Service-Worker-Cache `budget-v8`.

## 3.2.0 – Design «Himmel» (2026-12-11)

- Heller, luftiger Stil: leicht bläulicher Hintergrund, rundere Karten, weiche blaue Schatten.
- Neues Logo mit blauem Farbverlauf (kein Grün); App-Symbole neu erzeugt. Cache `budget-v5`.

## 3.1.0 – Blaue Farbpalette (2026-12-11)

- Kein Grün und Gelb mehr: Akzente, «gedeckt»/«fehlt», positive Beträge, Diagramme und die neutralen Flächen sind jetzt in Blautönen (Hell, Dunkel und Schwarz). Rot bleibt nur für Minusbeträge und Warnungen.
- Diagramme: Einnahmen in kräftigem Blau, Ausgaben in Hellblau (im dunklen Design Hellblau und Dunkelblau; Farben mit dem Prüfskript validiert).
- App-Symbol und Themenfarbe in Blau. Service-Worker-Cache `budget-v4`.

## 3.0.0 – Phase 3 (2026-12-11)

- **Berichte** mit selbst gezeichneten SVG-Diagrammen (ohne Bibliothek): Ausgaben nach Kategorie, Einnahmen gegen Ausgaben pro Monat, Verlauf des Vermögens der Budget-Konten. Zeitraum Monat, 3 Monate oder Jahr, Tippen zeigt den genauen Betrag, Tabellenansicht unter jedem Diagramm.
- **Alter des Geldes** (FIFO, Durchschnitt der letzten 10 Ausgaben) im Budget und in den Berichten, abschaltbar.
- **Neues Layout:** fünf Tabs unten bzw. Seitenleiste am Laptop, grosse Titel mit Beschreibung, runde Karten, einheitliche Listenzeilen mit Symbol, Akzentfarbe pro Bereich, ein Raster aus CSS-Variablen, Tippflächen ab 48 px.
- **Design:** Automatisch, Hell, Dunkel oder reines Schwarz (Mehr → Darstellung, pro Gerät).
- Schema unverändert (2), neue Einstellung `showAge` mit Standardwert in der Migration.
- Service-Worker-Cache `budget-v3`.
- Neue Tests für Zeiträume, Ausgaben nach Kategorie (Splits, Rückerstattungen, Monate), Einnahmen/Ausgaben (Startsaldo, Überweisungen), Vermögensverlauf, Alter des Geldes und die Diagramm-Zeichner.

## 2.0.0 – Phase 2 (2026-12-10)

- **Sparziele pro Kategorie:** monatlich, bis Datum (zeigt den nötigen Monatsbetrag) und Mindestbestand. Fortschrittsbalken und Hinweis «Es fehlen CHF …» in der Monatsansicht, Zusammenfassung und Knopf «Alle Ziele füllen» (soweit Zu verteilen reicht).
- **Geplante Buchungen:** einmalig bis jährlich (12 Rhythmen), Ausgabe/Einnahme/Überweisung, Liste mit den nächsten Terminen. Fällige Termine werden beim Öffnen zur Bestätigung vorgeschlagen (übernehmen, ändern, überspringen), verpasste Termine werden nachgeholt. Schnellerfassung zum Abtippen der YNAB-Liste und optionaler Import aus dem YNAB-API-JSON.
- **Einmaliger YNAB-Import** aus den zwei Dateien von «Export Plan»: Neustart ab diesem Monat (empfohlen) oder ganze Historie, Vorschau mit Kontrolle gegen YNAB, Sicherung und Rückgängig-Möglichkeit, auch im Einrichtungsassistenten erreichbar.
- Schema 2 mit Migration bestehender Daten und Sicherungen; die Regel «Minus wird mitgenommen» bleibt unverändert.
- Service-Worker-Cache `budget-v2`.
- Neue Tests für Ziele, Wiederholungen, Migration und den Import.

## 1.0.0 – Phase 1 (2026-12-10)

Erste Version.

- Umschlag-Budgetierung: Zu verteilen, Zugewiesen / Aktivität / Verfügbar pro Monat, Rollover. Ein Minus bei überzogenen Kategorien wird in den Folgemonat mitgenommen (Abweichung von YNAB, mit Tests).
- Geld zwischen Kategorien verschieben.
- Konten (Giro, Spar, Bargeld; im oder ausserhalb des Budgets), Überweisungen, Buchungen mit Split, Suche und Filter.
- Einrichtungsassistent mit Startsalden von Hand, Schweizer Standardkategorien, Kategorienverwaltung.
- JSON-Export/-Import mit Prüfung und Rückgängig-Möglichkeit, Sicherung in Google Drive mit Zeitstempel-Abgleich (nie still überschreiben), Demo-Daten.
- PWA: installierbar, offline, hell/dunkel, responsiv für Handy und Laptop mit Tastaturbedienung.
- Tests für die Budgetformeln und den Drive-Abgleich (`npm test`).

Nicht enthalten (später): Sparziele, geplante Transaktionen, einmaliger YNAB-Import (Phase 2), Berichte mit Diagrammen (Phase 3).
