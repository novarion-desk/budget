// Prognose «Reicht es bis Monatsende?» (rein, ohne Browser, testbar). Beträge in Rappen.
// Je Kategorie: Verfügbar heute gegen erwartete Ausgaben bis Monatsende.
//   erwartet = noch geplante Buchungen dieser Kategorie + (nur bei variablen Kategorien) das bisherige Tempo weitergeführt.
// Fix (nur offene Termine zählen, kein Tempo): Kategorien mit einer monatlichen oder selteneren Vorlage und Kategorien mit nur einer
// Ausgabe in diesem Monat (z. B. Miete, die am 1. bezahlt wurde, wäre sonst hochgerechnet).
import { monthView, accountBalance, isIncome } from './model.js';
import { monthOf, daysInMonth, lastDayOfMonth } from './format.js';
import { occurrences, FREQUENCIES } from './scheduled.js';

const MIN_DAYS = 5;   // Tempo erst ab dem 5. Tag des Monats schätzen

export function forecastMonth(s, today) {
  const month = monthOf(today);
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  const total = daysInMonth(y, m), elapsed = +today.slice(8, 10), left = total - elapsed;
  const end = lastDayOfMonth(month);
  const v = monthView(s, month);
  const onBudget = new Set(s.accounts.filter((a) => a.onBudget && !a.closed).map((a) => a.id));
  const sched = new Map(), fixed = new Set();
  let schedIncome = 0, schedOutNoCat = 0;
  for (const x of s.scheduled) {
    if (x.toAccountId || !onBudget.has(x.accountId)) continue;
    const f = FREQUENCIES[x.frequency];
    if (x.categoryId && !isIncome(x.categoryId) && x.amount < 0 && f && (f.months >= 1 || x.frequency === 'once')) fixed.add(x.categoryId);
    for (const d of occurrences(x, end, 400)) {
      if (d <= today) continue;
      if (x.amount > 0) schedIncome += x.amount;
      else if (x.categoryId && !isIncome(x.categoryId)) sched.set(x.categoryId, (sched.get(x.categoryId) || 0) - x.amount);
      else schedOutNoCat += -x.amount;
    }
  }
  const monthTx = new Map();
  for (const t of s.transactions) {
    if (t.transferTxnId || t.date.slice(0, 7) !== month || t.date > today) continue;
    for (const [cid, amt] of t.splits ? t.splits.map((p) => [p.categoryId, p.amount]) : [[t.categoryId, t.amount]]) if (cid && amt < 0) monthTx.set(cid, (monthTx.get(cid) || 0) + 1);
  }
  const groups = new Map(s.groups.map((g) => [g.id, g.name]));
  const categories = [];
  for (const c of s.categories) {
    if (c.hidden) continue;
    const available = v.available[c.id] || 0;
    const spent = Math.max(0, -(v.activity[c.id] || 0));
    const scheduledLeft = sched.get(c.id) || 0;
    const isFixed = fixed.has(c.id) || (monthTx.get(c.id) || 0) < 2;
    const rate = !isFixed && elapsed >= MIN_DAYS && spent > 0 ? spent / elapsed : 0;   // pro Tag
    const pace = Math.round(rate * left);
    const expected = scheduledLeft + pace;
    if (!available && !spent && !expected) continue;
    const projectedEnd = available - expected;
    let runOutDay = null;
    if (rate > 0 && available > 0) { const d = elapsed + Math.floor(available / rate); if (d < total) runOutDay = d; }
    else if (rate > 0 && available <= 0) runOutDay = elapsed;
    categories.push({ id: c.id, name: c.name, group: groups.get(c.groupId) || '', available, spent, scheduledLeft, pace, expected, projectedEnd, runOutDay, fixed: isFixed });
  }
  categories.sort((a, b) => a.projectedEnd - b.projectedEnd);
  const balance = [...onBudget].reduce((n, id) => n + accountBalance(s, id, today), 0);
  const remaining = categories.reduce((n, c) => n + c.expected, 0) + schedOutNoCat;
  const reserve = balance + schedIncome - remaining;
  const atRisk = categories.filter((c) => c.projectedEnd < 0);
  return { month, today, daysLeft: left, categories, atRisk, overall: { balance, remaining, income: schedIncome, reserve, ok: reserve >= 0 } };
}
