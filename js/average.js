// «Schnitt»: durchschnittliche Monatsausgaben pro Kategorie als Budget-Vorschlag. Reines JavaScript, läuft auch in Node.
import { monthOf, addMonths } from './format.js';
import { spendingByCategory } from './reports.js';
import { getCategory, monthView } from './model.js';

export const AVG_PERIODS = [3, 6, 12];
const roundUp = (c, step) => Math.ceil(c / step) * step;

/** Erster Monat mit einer Buchung auf einem Budget-Konto (oder null). */
function firstMonth(s) {
  const on = new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));
  let min = null;
  for (const t of s.transactions) if (on.has(t.accountId) && t.kind !== 'start' && (min === null || t.date < min)) min = t.date;
  return min ? monthOf(min) : null;
}

/**
 * Durchschnitt der letzten `n` abgeschlossenen Monate vor `month` (Monate vor der ersten Buchung zählen nicht mit).
 * Gibt {months, rows: [{categoryId, name, groupName, avg, suggested, assigned}]} zurück, rows absteigend nach Betrag.
 * suggested = Durchschnitt auf ganze CHF 5 aufgerundet (step in Rappen).
 */
export function averageSpending(s, month, n = 3, step = 500) {
  const first = firstMonth(s);
  const months = [];
  for (let i = n; i >= 1; i--) { const m = addMonths(month, -i); if (first && m >= first) months.push(m); }
  if (!months.length) return { months, rows: [] };
  const spend = spendingByCategory(s, months);
  const v = monthView(s, month);
  const rows = spend.items.filter((i) => getCategory(s, i.categoryId) && !getCategory(s, i.categoryId).hidden).map((i) => {
    const avg = Math.round(i.amount / months.length);
    return { categoryId: i.categoryId, name: i.name, groupName: i.groupName, avg, suggested: roundUp(avg, step), assigned: (v.assigned && v.assigned[i.categoryId]) || 0 };
  }).filter((r) => r.avg > 0);
  return { months, rows };
}
