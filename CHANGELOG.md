# Changelog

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
