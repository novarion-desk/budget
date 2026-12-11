// Geplante und wiederkehrende Buchungen (rein, ohne Browser, testbar). Beträge in Rappen.
// scheduled[]: {id, accountId, toAccountId|null, payee, categoryId|null, memo, amount, frequency, nextDate, anchorDay}
//   normale Buchung: amount mit Vorzeichen (Ausgabe negativ)
//   Überweisung (toAccountId gesetzt): amount > 0, von accountId nach toAccountId
//   nextDate: nächster noch nicht verbuchter Termin. anchorDay: Tag im Monat, auf den Monatsrhythmen zurückspringen (31. -> 28. -> 31.)
import { uid, getAccount, getCategory, addTransaction, addTransfer, isIncome } from './model.js';
import { addDays, addMonthsToDate } from './format.js';

export const FREQUENCIES = {
  once: { label: 'Einmalig' },
  daily: { label: 'Täglich', days: 1 },
  weekly: { label: 'Wöchentlich', days: 7 },
  every2weeks: { label: 'Alle 2 Wochen', days: 14 },
  every4weeks: { label: 'Alle 4 Wochen', days: 28 },
  monthly: { label: 'Monatlich', months: 1 },
  every2months: { label: 'Alle 2 Monate', months: 2 },
  every3months: { label: 'Vierteljährlich', months: 3 },
  every4months: { label: 'Alle 4 Monate', months: 4 },
  every6months: { label: 'Halbjährlich', months: 6 },
  yearly: { label: 'Jährlich', months: 12 },
  every2years: { label: 'Alle 2 Jahre', months: 24 }
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (iso) => DATE_RE.test(iso || '') && addDays(iso, 0) === iso;

/** Termin nach `date` (null bei «einmalig»). */
export function nextOccurrence(frequency, date, anchorDay) {
  const f = FREQUENCIES[frequency];
  if (!f) throw new Error('Unbekannter Rhythmus.');
  if (f.days) return addDays(date, f.days);
  if (f.months) return addMonthsToDate(date, f.months, anchorDay);
  return null;
}

export const getScheduled = (s, id) => s.scheduled.find((x) => x.id === id);

function normalize(s, f, { allowIncomplete = false } = {}) {
  const account = getAccount(s, f.accountId);
  if (!account) throw new Error('Bitte ein Konto wählen.');
  if (!FREQUENCIES[f.frequency]) throw new Error('Bitte einen Rhythmus wählen.');
  if (!realDate(f.nextDate)) throw new Error('Bitte ein gültiges Datum angeben.');
  if (!Number.isInteger(f.amount) || f.amount === 0) throw new Error('Bitte einen gültigen Betrag eingeben.');
  const transfer = !!f.toAccountId;
  let categoryId = f.categoryId || null, amount = f.amount;
  if (transfer) {
    const to = getAccount(s, f.toAccountId);
    if (!to) throw new Error('Zielkonto nicht gefunden.');
    if (to.id === account.id) throw new Error('Von und Nach müssen verschiedene Konten sein.');
    amount = Math.abs(amount);
    if (to.onBudget === account.onBudget) categoryId = null;
    else if (!categoryId && !allowIncomplete) throw new Error('Bei einer Überweisung aus dem oder ins Budget braucht es eine Kategorie.');
  } else if (!account.onBudget) categoryId = null;
  else if (!categoryId && !allowIncomplete) throw new Error('Bitte eine Kategorie wählen.');
  if (categoryId && !isIncome(categoryId) && !getCategory(s, categoryId)) throw new Error('Kategorie nicht gefunden.');
  return {
    accountId: account.id, toAccountId: transfer ? f.toAccountId : null, payee: String(f.payee || '').trim(), categoryId,
    memo: String(f.memo || '').trim(), amount, frequency: f.frequency, nextDate: f.nextDate
  };
}

export function addScheduled(s, f, opts) {
  const x = normalize(s, f, opts);
  x.id = uid();
  x.anchorDay = +x.nextDate.slice(8, 10);
  s.scheduled.push(x);
  return x;
}
export function updateScheduled(s, id, patch) {
  const x = getScheduled(s, id);
  if (!x) throw new Error('Geplante Buchung nicht gefunden.');
  const n = normalize(s, { ...x, ...patch });
  Object.assign(x, n);
  if ('nextDate' in patch) x.anchorDay = +x.nextDate.slice(8, 10);
  return x;
}
export function deleteScheduled(s, id) { s.scheduled = s.scheduled.filter((x) => x.id !== id); }

/** Termin als erledigt/übersprungen markieren: nächster Termin, bei «einmalig» wird die Vorlage entfernt. */
function advance(s, x) {
  const next = nextOccurrence(x.frequency, x.nextDate, x.anchorDay);
  if (next) x.nextDate = next; else s.scheduled = s.scheduled.filter((y) => y.id !== x.id);
}
export function skipScheduled(s, id) {
  const x = getScheduled(s, id);
  if (!x) throw new Error('Geplante Buchung nicht gefunden.');
  advance(s, x);
}
/**
 * Fälligen Termin (x.nextDate) verbuchen. overrides: date, amount, payee, categoryId, memo, accountId, toAccountId
 * (für «ändern» vor dem Übernehmen; die Vorlage selbst bleibt unverändert). Bei einem Fehler wird nichts geändert.
 */
export function postScheduled(s, id, overrides = {}) {
  const x = getScheduled(s, id);
  if (!x) throw new Error('Geplante Buchung nicht gefunden.');
  const v = { ...x, date: x.nextDate, ...overrides };
  let created;
  if (v.toAccountId) {
    created = addTransfer(s, { fromAccountId: v.accountId, toAccountId: v.toAccountId, date: v.date, amount: Math.abs(v.amount), memo: v.memo, categoryId: v.categoryId });
  } else {
    created = [addTransaction(s, { accountId: v.accountId, date: v.date, payee: v.payee, categoryId: v.categoryId, memo: v.memo, amount: v.amount })];
  }
  advance(s, x);
  return created;
}

const CAP = 1000;
/** Alle Termine einer Vorlage ab nextDate bis und mit `until` (höchstens `limit`). */
export function occurrences(x, until, limit = CAP) {
  const out = [];
  let d = x.nextDate;
  while (d && d <= until && out.length < limit) { out.push(d); d = nextOccurrence(x.frequency, d, x.anchorDay); }
  return out;
}

/**
 * Fällige Vorlagen (nextDate <= today), eine Zeile je Vorlage mit dem ältesten offenen Termin.
 * `count` = Anzahl fälliger Termine insgesamt (verpasste werden nachgeholt, einer nach dem anderen).
 */
export function dueScheduled(s, today) {
  return s.scheduled.filter((x) => x.nextDate <= today)
    .map((x) => ({ id: x.id, date: x.nextDate, count: occurrences(x, today).length }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Kommende Termine aller Vorlagen zwischen from und to (inklusive), nach Datum sortiert. Überfällige kommen zuerst. */
export function upcomingScheduled(s, from, to, limit = 100) {
  const list = [];
  for (const x of s.scheduled) for (const date of occurrences(x, to, 400)) list.push({ id: x.id, date, overdue: date < from });
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return list.slice(0, limit);
}
