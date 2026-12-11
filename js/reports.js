// Berichtsberechnungen (Phase 3). Reines JavaScript ohne Browser-Abhängigkeiten, läuft auch in Node für die Tests.
// Grundlage sind wie beim Budget die Rohdaten: nur Buchungen auf Konten «im Budget», alle Beträge in Rappen.
//   Einnahme  = Buchungszeile mit der Pseudo-Kategorie «Einnahme» (ohne den Startsaldo, der ist keine Einnahme).
//   Ausgabe   = Buchungszeile mit einer echten Kategorie, netto (Rückerstattungen verringern die Ausgabe).
// Überweisungen zwischen Budget-Konten haben keine Kategorie und zählen nirgends. Eine Überweisung auf ein Konto
// ausserhalb des Budgets (mit Kategorie) zählt wie im Budget als Ausgabe dieser Kategorie.
import { isIncome, getCategory } from './model.js';
import { addMonths, lastDayOfMonth, monthOf } from './format.js';

export const PERIODS = {
  month: { months: 1, label: 'Monat' },
  quarter: { months: 3, label: '3 Monate' },
  year: { months: 12, label: 'Jahr' }
};

/** Monate eines Zeitraums, aufsteigend, der letzte ist `endMonth`. */
export function periodMonths(period, endMonth) {
  const n = (PERIODS[period] || PERIODS.month).months;
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addMonths(endMonth, -i));
  return out;
}

/** Monate für die Verlaufsdiagramme: mindestens 6 Monate, bei «Jahr» 12. */
export function trendMonths(period, endMonth) {
  const n = Math.max((PERIODS[period] || PERIODS.month).months, 6);
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addMonths(endMonth, -i));
  return out;
}

const budgetIds = (s) => new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));

/** Alle Buchungszeilen mit Kategorie auf Budget-Konten (Splits aufgelöst). */
function* lines(s) {
  const on = budgetIds(s);
  for (const t of s.transactions) {
    if (!on.has(t.accountId)) continue;
    const parts = t.splits ? t.splits : [{ categoryId: t.categoryId, amount: t.amount }];
    for (const p of parts) if (p.categoryId) yield { date: t.date, month: monthOf(t.date), categoryId: p.categoryId, amount: p.amount, kind: t.kind, txn: t.id };
  }
}

/**
 * Ausgaben nach Kategorie über mehrere Monate (netto). Gibt absteigend sortierte Einträge mit Betrag > 0 zurück.
 * { items: [{categoryId, name, groupName, amount}], total }
 */
export function spendingByCategory(s, months) {
  const set = new Set(months);
  const sum = new Map();
  for (const l of lines(s)) {
    if (isIncome(l.categoryId) || !set.has(l.month)) continue;
    sum.set(l.categoryId, (sum.get(l.categoryId) || 0) - l.amount);
  }
  const items = [];
  for (const [categoryId, amount] of sum) {
    if (amount <= 0) continue;
    const c = getCategory(s, categoryId);
    const g = c && s.groups.find((x) => x.id === c.groupId);
    items.push({ categoryId, name: c ? c.name : '(gelöschte Kategorie)', groupName: g ? g.name : '', amount });
  }
  items.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'de'));
  return { items, total: items.reduce((n, i) => n + i.amount, 0) };
}

/** Die grössten `top` Kategorien einzeln, der Rest als «Übrige» (nur wenn mehr als eine übrig bleibt). */
export function topWithRest(items, top = 8) {
  if (items.length <= top + 1) return items.map((i) => ({ ...i }));
  const head = items.slice(0, top).map((i) => ({ ...i }));
  const rest = items.slice(top);
  head.push({ categoryId: null, name: `Übrige (${rest.length})`, groupName: '', amount: rest.reduce((n, i) => n + i.amount, 0), rest: true });
  return head;
}

/** Pro Monat: Einnahmen, Ausgaben (netto) und Differenz. */
export function incomeVsExpenses(s, months) {
  const rows = new Map(months.map((m) => [m, { month: m, income: 0, expenses: 0, net: 0 }]));
  for (const l of lines(s)) {
    const r = rows.get(l.month);
    if (!r) continue;
    if (isIncome(l.categoryId)) { if (l.kind !== 'start') r.income += l.amount; }
    else r.expenses -= l.amount;
  }
  const out = [...rows.values()];
  out.forEach((r) => { r.net = r.income - r.expenses; });
  return out;
}

/** Summe aller Budget-Konten am Ende jedes Monats (Gesamtvermögen im Budget). */
export function netWorthSeries(s, months) {
  const on = budgetIds(s);
  const txs = s.transactions.filter((t) => on.has(t.accountId)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let i = 0, total = 0;
  return months.map((month) => {
    const end = lastDayOfMonth(month);
    while (i < txs.length && txs[i].date <= end) total += txs[i++].amount;
    return { month, total };
  });
}

/** Summen über einen Zeitraum: Einnahmen, Ausgaben, Differenz. */
export function periodTotals(s, months) {
  const rows = incomeVsExpenses(s, months);
  const income = rows.reduce((n, r) => n + r.income, 0), expenses = rows.reduce((n, r) => n + r.expenses, 0);
  return { income, expenses, net: income - expenses };
}

// ---------------------------------------------------------------- Alter des Geldes
const dayNumber = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;

/**
 * Alter des Geldes (FIFO, in Tagen): Jeder eingenommene Franken wartet in einer Warteschlange. Eine Ausgabe verbraucht
 * die ältesten Franken zuerst; ihr Alter ist die Zeit zwischen Einnahme und Ausgabe. Das Alter des Geldes ist der
 * betragsgewichtete Durchschnitt der letzten `sample` Ausgaben bis und mit `asOf`.
 * Ausnahmen: Startsalden haben ein unbekanntes Alter und gehen nicht in den Durchschnitt ein (sie werden aber verbraucht).
 * Wird mehr ausgegeben, als in der Warteschlange liegt (Überziehung), zählt nur der gedeckte Teil.
 * Ergebnis: { days: ganze Tage oder null (zu wenig Daten), samples: Anzahl berücksichtigter Ausgaben }.
 */
export function ageOfMoney(s, asOf, { sample = 10 } = {}) {
  const ev = [];
  for (const l of lines(s)) if (l.date <= asOf) ev.push({ ...l, ord: ev.length });
  // Pro Tag zuerst die Zugänge, dann die Ausgaben.
  ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.amount > 0) - (a.amount > 0) || a.ord - b.ord));
  const queue = [];
  let head = 0;
  const spends = [];
  for (const e of ev) {
    if (e.amount > 0) { queue.push({ day: dayNumber(e.date), left: e.amount, start: e.kind === 'start' }); continue; }
    let need = -e.amount, sum = 0, amt = 0;
    const day = dayNumber(e.date);
    while (need > 0 && head < queue.length) {
      const lot = queue[head];
      const take = Math.min(lot.left, need);
      if (!lot.start) { sum += take * (day - lot.day); amt += take; }
      lot.left -= take; need -= take;
      if (lot.left === 0) head++;
    }
    if (amt > 0) {
      const last = spends[spends.length - 1];
      if (last && last.txn === e.txn) { last.sum += sum; last.amt += amt; } else spends.push({ txn: e.txn, sum, amt });
    }
  }
  const used = spends.slice(-sample);
  const amt = used.reduce((n, x) => n + x.amt, 0);
  if (!amt) return { days: null, samples: 0 };
  return { days: Math.round(used.reduce((n, x) => n + x.sum, 0) / amt), samples: used.length };
}
