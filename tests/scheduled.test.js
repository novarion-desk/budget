// Geplante Buchungen: Wiederholungen (Monatsende, Schaltjahr), Fälligkeit, Verbuchen, Überspringen. Ausführen: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, addAccount, addGroup, addCategory, accountBalance, computeBudget, monthView, validateDocument, migrate, INCOME
} from '../js/model.js';
import {
  FREQUENCIES, nextOccurrence, addScheduled, updateScheduled, deleteScheduled, skipScheduled, postScheduled,
  dueScheduled, upcomingScheduled, occurrences
} from '../js/scheduled.js';

function setup() {
  const s = emptyState();
  const giro = addAccount(s, { name: 'Privat', type: 'checking' });
  const spar = addAccount(s, { name: 'Sparen', type: 'savings' });
  const bank = addAccount(s, { name: 'Anlage', type: 'savings', onBudget: false });
  const g = addGroup(s, 'Alltag');
  const miete = addCategory(s, g.id, 'Miete');
  const abo = addCategory(s, g.id, 'Abos');
  return { s, giro, spar, bank, miete, abo };
}
const seq = (freq, start, n, anchor) => { const out = [start]; while (out.length < n) out.push(nextOccurrence(freq, out[out.length - 1], anchor ?? +start.slice(8))); return out; };

test('Wiederholung monatlich: Monatsende springt zurück auf den Ankertag (31. -> 28. -> 31. -> 30.)', () => {
  assert.deepEqual(seq('monthly', '2026-01-31', 5), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  assert.deepEqual(seq('monthly', '2028-01-31', 3), ['2028-01-31', '2028-02-29', '2028-03-31'], 'Schaltjahr');
  assert.deepEqual(seq('monthly', '2026-11-30', 4), ['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28'], 'Jahreswechsel');
  assert.deepEqual(seq('monthly', '2026-03-15', 3), ['2026-03-15', '2026-04-15', '2026-05-15']);
});

test('Wiederholung jährlich: 29. Februar nur im Schaltjahr, sonst 28.', () => {
  assert.deepEqual(seq('yearly', '2028-02-29', 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(seq('every2years', '2026-06-10', 3), ['2026-06-10', '2028-06-10', '2030-06-10']);
});

test('Wiederholung wöchentlich und weitere Rhythmen', () => {
  assert.deepEqual(seq('weekly', '2026-12-28', 3), ['2026-12-28', '2027-01-04', '2027-01-11']);
  assert.deepEqual(seq('every2weeks', '2028-02-20', 3), ['2028-02-20', '2028-03-05', '2028-03-19'], 'über den 29.2. hinweg');
  assert.deepEqual(seq('every4weeks', '2026-01-01', 3), ['2026-01-01', '2026-01-29', '2026-02-26']);
  assert.deepEqual(seq('every3months', '2026-11-30', 3), ['2026-11-30', '2027-02-28', '2027-05-30']);
  assert.deepEqual(seq('every6months', '2026-08-31', 3), ['2026-08-31', '2027-02-28', '2027-08-31']);
  assert.deepEqual(seq('daily', '2026-02-27', 3), ['2026-02-27', '2026-02-28', '2026-03-01']);
  assert.equal(nextOccurrence('once', '2026-01-01'), null);
  assert.throws(() => nextOccurrence('gibtsnicht', '2026-01-01'), /Rhythmus/);
  for (const f of Object.keys(FREQUENCIES)) assert.ok(FREQUENCIES[f].label);
});

test('Vorlage anlegen: Prüfung der Eingaben', () => {
  const { s, giro, spar, bank, miete } = setup();
  const ok = { accountId: giro.id, payee: 'Vermieter', categoryId: miete.id, amount: -150000, frequency: 'monthly', nextDate: '2026-03-01' };
  assert.throws(() => addScheduled(s, { ...ok, accountId: 'x' }), /Konto/);
  assert.throws(() => addScheduled(s, { ...ok, amount: 0 }), /Betrag/);
  assert.throws(() => addScheduled(s, { ...ok, amount: 12.5 }), /Betrag/);
  assert.throws(() => addScheduled(s, { ...ok, nextDate: '2026-02-30' }), /Datum/);
  assert.throws(() => addScheduled(s, { ...ok, frequency: 'x' }), /Rhythmus/);
  assert.throws(() => addScheduled(s, { ...ok, categoryId: null }), /Kategorie/);
  assert.throws(() => addScheduled(s, { ...ok, categoryId: 'nope' }), /Kategorie/);
  assert.throws(() => addScheduled(s, { accountId: giro.id, toAccountId: giro.id, amount: 100, frequency: 'monthly', nextDate: '2026-03-01' }), /verschiedene/);
  assert.throws(() => addScheduled(s, { accountId: giro.id, toAccountId: bank.id, amount: 100, frequency: 'monthly', nextDate: '2026-03-01' }), /braucht es eine Kategorie/);
  assert.equal(s.scheduled.length, 0, 'bei Fehlern wird nichts angelegt');
  const x = addScheduled(s, ok);
  assert.equal(x.anchorDay, 1);
  const t = addScheduled(s, { accountId: giro.id, toAccountId: spar.id, amount: -30000, categoryId: miete.id, frequency: 'monthly', nextDate: '2026-03-26' });
  assert.equal(t.amount, 30000, 'Überweisungen haben einen positiven Betrag');
  assert.equal(t.categoryId, null, 'zwischen zwei Budget-Konten ohne Kategorie');
  assert.equal(s.scheduled.length, 2);
  // Konto ausserhalb des Budgets: keine Kategorie
  const o = addScheduled(s, { accountId: bank.id, payee: 'Zins', amount: 500, categoryId: miete.id, frequency: 'yearly', nextDate: '2026-12-31' });
  assert.equal(o.categoryId, null);
});

test('Vorlage ändern und löschen; Ankertag folgt dem neuen Datum', () => {
  const { s, giro, abo } = setup();
  const x = addScheduled(s, { accountId: giro.id, payee: 'Netflix', categoryId: abo.id, amount: -1990, frequency: 'monthly', nextDate: '2026-01-31' });
  assert.equal(x.anchorDay, 31);
  updateScheduled(s, x.id, { amount: -2290, nextDate: '2026-02-15' });
  assert.equal(x.amount, -2290); assert.equal(x.anchorDay, 15);
  assert.throws(() => updateScheduled(s, x.id, { amount: 0 }), /Betrag/);
  assert.equal(x.amount, -2290);
  assert.throws(() => updateScheduled(s, 'nope', {}), /nicht gefunden/);
  deleteScheduled(s, x.id);
  assert.equal(s.scheduled.length, 0);
});

test('Fällig: verpasste Termine werden gezählt und einer nach dem anderen nachgeholt', () => {
  const { s, giro, miete } = setup();
  addScheduled(s, { accountId: giro.id, payee: 'Vermieter', categoryId: miete.id, amount: -150000, frequency: 'monthly', nextDate: '2026-01-31' });
  assert.deepEqual(dueScheduled(s, '2026-01-30'), []);
  const due = dueScheduled(s, '2026-04-02');
  assert.equal(due.length, 1); assert.equal(due[0].date, '2026-01-31'); assert.equal(due[0].count, 3);   // 31.1., 28.2., 31.3.
  const id = s.scheduled[0].id;
  postScheduled(s, id);
  assert.equal(s.scheduled[0].nextDate, '2026-02-28');
  assert.equal(dueScheduled(s, '2026-04-02')[0].count, 2);
  postScheduled(s, id); postScheduled(s, id);
  assert.equal(s.scheduled[0].nextDate, '2026-04-30');
  assert.deepEqual(dueScheduled(s, '2026-04-02'), []);
  assert.deepEqual(s.transactions.map((t) => t.date), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.ok(s.transactions.every((t) => t.amount === -150000 && t.payee === 'Vermieter' && t.categoryId === miete.id));
});

test('Verbuchen: Buchung entsteht, Budget und Saldo ändern sich, «ändern» überschreibt nur diese eine Buchung', () => {
  const { s, giro, abo } = setup();
  s.transactions.push({ id: 'i', accountId: giro.id, date: '2026-01-01', payee: 'Lohn', categoryId: INCOME, amount: 100000, memo: '', splits: null, transferAccountId: null, transferTxnId: null, kind: 'normal' });
  const x = addScheduled(s, { accountId: giro.id, payee: 'Spotify', categoryId: abo.id, amount: -1500, frequency: 'monthly', nextDate: '2026-02-10' });
  postScheduled(s, x.id, { amount: -1700, memo: 'Preiserhöhung' });
  assert.equal(accountBalance(s, giro.id), 100000 - 1700);
  assert.equal(monthView(s, '2026-02').activity[abo.id], -1700);
  assert.equal(s.transactions.at(-1).memo, 'Preiserhöhung');
  assert.equal(x.amount, -1500, 'Vorlage bleibt unverändert');
  assert.equal(x.nextDate, '2026-03-10');
  postScheduled(s, x.id, { date: '2026-03-12' });
  assert.equal(s.transactions.at(-1).date, '2026-03-12');
  assert.equal(x.nextDate, '2026-04-10');
});

test('Verbuchen mit Fehler ändert nichts (z. B. Kategorie fehlt)', () => {
  const { s, giro } = setup();
  const x = addScheduled(s, { accountId: giro.id, payee: 'Unklar', amount: -500, frequency: 'monthly', nextDate: '2026-02-10' }, { allowIncomplete: true });
  assert.equal(x.categoryId, null);
  assert.throws(() => postScheduled(s, x.id), /Kategorie/);
  assert.equal(s.transactions.length, 0); assert.equal(x.nextDate, '2026-02-10');
  const cat = addCategory(s, addGroup(s, 'G').id, 'Sonstiges');
  postScheduled(s, x.id, { categoryId: cat.id });
  assert.equal(s.transactions.length, 1); assert.equal(x.nextDate, '2026-03-10');
});

test('Überspringen schiebt nur den Termin weiter, es gibt keine Buchung', () => {
  const { s, giro, abo } = setup();
  const x = addScheduled(s, { accountId: giro.id, payee: 'Abo', categoryId: abo.id, amount: -990, frequency: 'weekly', nextDate: '2026-02-02' });
  skipScheduled(s, x.id);
  assert.equal(x.nextDate, '2026-02-09'); assert.equal(s.transactions.length, 0);
});

test('Einmalig: nach Verbuchen oder Überspringen verschwindet die Vorlage', () => {
  const { s, giro, abo } = setup();
  const a = addScheduled(s, { accountId: giro.id, payee: 'Steuer', categoryId: abo.id, amount: -50000, frequency: 'once', nextDate: '2026-02-02' });
  const b = addScheduled(s, { accountId: giro.id, payee: 'Büro', categoryId: abo.id, amount: -9000, frequency: 'once', nextDate: '2026-02-03' });
  postScheduled(s, a.id);
  assert.deepEqual(s.scheduled.map((x) => x.id), [b.id]);
  skipScheduled(s, b.id);
  assert.equal(s.scheduled.length, 0);
  assert.equal(s.transactions.length, 1);
});

test('Geplante Überweisung: zwei verknüpfte Buchungen; ins Budget hinein/heraus mit Kategorie', () => {
  const { s, giro, spar, bank, abo } = setup();
  const x = addScheduled(s, { accountId: giro.id, toAccountId: spar.id, amount: 30000, frequency: 'monthly', nextDate: '2026-02-26' });
  postScheduled(s, x.id);
  assert.equal(accountBalance(s, giro.id), -30000); assert.equal(accountBalance(s, spar.id), 30000);
  assert.equal(s.transactions.length, 2);
  assert.equal(s.transactions[0].transferTxnId, s.transactions[1].id);
  const y = addScheduled(s, { accountId: giro.id, toAccountId: bank.id, categoryId: abo.id, amount: 10000, frequency: 'monthly', nextDate: '2026-02-27' });
  postScheduled(s, y.id);
  assert.equal(monthView(s, '2026-02').activity[abo.id], -10000, 'Geld verlässt das Budget: zählt als Ausgabe der Kategorie');
});

test('Kommende Termine: sortiert, mit mehreren Terminen je Vorlage, Überfälliges zuerst markiert', () => {
  const { s, giro, abo, miete } = setup();
  const w = addScheduled(s, { accountId: giro.id, payee: 'Wöchentlich', categoryId: abo.id, amount: -100, frequency: 'weekly', nextDate: '2026-03-02' });
  const m = addScheduled(s, { accountId: giro.id, payee: 'Monatlich', categoryId: miete.id, amount: -100, frequency: 'monthly', nextDate: '2026-02-28' });
  const list = upcomingScheduled(s, '2026-03-01', '2026-03-16');
  assert.deepEqual(list.map((e) => e.date + (e.overdue ? '!' : '')), ['2026-02-28!', '2026-03-02', '2026-03-09', '2026-03-16']);
  assert.equal(list[0].id, m.id); assert.equal(list[1].id, w.id);
  assert.equal(upcomingScheduled(s, '2026-03-01', '2026-12-31', 5).length, 5, 'limit');
  assert.equal(occurrences(w, '2026-03-02').length, 1);
});

test('Sicherungsdatei: geplante Buchungen werden geprüft und migriert', () => {
  const { s, giro, abo } = setup();
  addScheduled(s, { accountId: giro.id, payee: 'Abo', categoryId: abo.id, amount: -990, frequency: 'monthly', nextDate: '2026-02-02' });
  const doc = { app: 'budget', schema: 2, data: JSON.parse(JSON.stringify(s)) };
  assert.equal(validateDocument(doc), null);
  doc.data.scheduled[0].amount = 1.5;
  assert.match(validateDocument(doc), /geplanten Buchung/);
  doc.data.scheduled[0].amount = -990; doc.data.scheduled[0].accountId = 'weg';
  assert.match(validateDocument(doc), /unbekanntes Konto/);
  const m = migrate({ ...s, scheduled: [{ id: 'z', accountId: giro.id, amount: -5, frequency: 'monthly', nextDate: '2026-05-31' }, { id: 'kaputt' }] });
  assert.equal(m.scheduled.length, 1); assert.equal(m.scheduled[0].anchorDay, 31); assert.equal(m.scheduled[0].toAccountId, null);
});
