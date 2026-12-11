// Sparziele pro Kategorie (rein, ohne Browser, testbar). Alle Beträge in Rappen.
// Ziel-Arten (category.goal):
//   monthly  {amount}            jeden Monat mindestens `amount` zuweisen
//   byDate   {amount, dueDate}   bis zum Fälligkeitsmonat `amount` angespart haben; zeigt den nötigen Monatsbetrag
//   minimum  {amount}            Verfügbar soll am Monatsende mindestens `amount` betragen
import { monthView, getCategory, setAssigned } from './model.js';
import { monthDiff } from './format.js';

/**
 * Stand des Ziels einer Kategorie in einem Monat:
 *   need      Betrag, der diesen Monat nötig ist (monthly: amount; byDate: Monatsrate; minimum: Auffüllung auf den Mindestbestand)
 *   missing   davon noch nicht zugewiesen (0 = Ziel diesen Monat gedeckt)
 *   progress  0..1 für den Fortschrittsbalken
 * `v` ist optional: ein vorberechneter monthView, damit man nicht für jede Kategorie neu rechnet.
 */
export function goalStatus(s, month, catId, v = monthView(s, month)) {
  const c = getCategory(s, catId), g = c && c.goal;
  if (!g) return null;
  const assigned = v.assigned[catId] || 0, available = v.available[catId] || 0, activity = v.activity[catId] || 0;
  const startAvail = available - assigned - activity;            // Verfügbar zu Monatsbeginn (inkl. mitgenommenem Minus)
  let need, progress, monthsLeft = null;
  if (g.type === 'monthly') {
    need = g.amount;
    progress = assigned / g.amount;
  } else if (g.type === 'byDate') {
    monthsLeft = Math.max(1, monthDiff(month, g.dueDate.slice(0, 7)) + 1);     // der Fälligkeitsmonat zählt mit
    need = Math.max(0, Math.ceil((g.amount - startAvail) / monthsLeft));
    progress = available / g.amount;
  } else {
    need = Math.max(0, g.amount - startAvail);
    progress = available / g.amount;
  }
  const missing = g.type === 'minimum' ? Math.max(0, g.amount - available) : Math.max(0, need - assigned);
  return { goal: g, need, missing, covered: missing === 0, progress: Math.min(1, Math.max(0, progress)), assigned, available, monthsLeft };
}

/** Alle Kategorien mit Ziel (nicht ausgeblendet) in Anzeigereihenfolge, mit Status. */
export function goalStatuses(s, month, v = monthView(s, month)) {
  const out = [];
  for (const g of [...s.groups].sort((a, b) => a.sort - b.sort)) {
    for (const c of s.categories.filter((x) => x.groupId === g.id).sort((a, b) => a.sort - b.sort)) {
      if (!c.goal || c.hidden) continue;
      out.push({ category: c, ...goalStatus(s, month, c.id, v) });
    }
  }
  return out;
}

/** Zusammenfassung für die Kopfzeile: Anzahl Ziele, davon nicht gedeckt, Summe fehlend. */
export function goalSummary(s, month, v) {
  const list = goalStatuses(s, month, v);
  const open = list.filter((x) => !x.covered);
  return { total: list.length, open: open.length, missing: open.reduce((n, x) => n + x.missing, 0) };
}

/**
 * «Alle Ziele füllen»: weist die fehlenden Beträge der Reihe nach zu, soweit «Zu verteilen» reicht.
 * Reicht es nicht mehr ganz, bekommt die letzte Kategorie den Rest (teilweise gedeckt), danach wird nichts mehr zugewiesen.
 * Gibt {given, full, partial, unfunded, left} zurück.
 */
export function fundGoals(s, month) {
  const v = monthView(s, month);
  let left = Math.max(0, v.toAssign);
  const res = { given: 0, full: 0, partial: 0, unfunded: 0, left: 0 };
  for (const st of goalStatuses(s, month, v)) {
    if (st.covered) continue;
    const give = Math.min(st.missing, left);
    if (give <= 0) { res.unfunded++; continue; }
    setAssigned(s, month, st.category.id, (v.assigned[st.category.id] || 0) + give);
    left -= give; res.given += give;
    if (give === st.missing) res.full++; else res.partial++;
  }
  res.left = left;
  return res;
}
