// Sparziele: Fortschritt, nötiger Betrag je Monat, «Alle Ziele füllen». Ausführen: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, addAccount, addGroup, addCategory, addTransaction, setAssigned, setGoal, monthView, validateDocument, migrate, INCOME
} from '../js/model.js';
import { goalStatus, goalStatuses, goalSummary, fundGoals } from '../js/goals.js';

function setup() {
  const s = emptyState();
  const giro = addAccount(s, { name: 'Privat', type: 'checking' });
  const g = addGroup(s, 'Alltag');
  const ferien = addCategory(s, g.id, 'Ferien');
  const miete = addCategory(s, g.id, 'Miete');
  const notgroschen = addCategory(s, g.id, 'Notgroschen');
  return { s, giro, ferien, miete, notgroschen };
}
const income = (s, giro, date, amount) => addTransaction(s, { accountId: giro.id, date, payee: 'Lohn', categoryId: INCOME, amount });

test('Ziel setzen: Prüfung und Entfernen', () => {
  const { s, ferien } = setup();
  setGoal(s, ferien.id, { type: 'monthly', amount: 20000 });
  assert.deepEqual(ferien.goal, { type: 'monthly', amount: 20000 });
  assert.throws(() => setGoal(s, ferien.id, { type: 'monthly', amount: 0 }), /grösser als 0/);
  assert.throws(() => setGoal(s, ferien.id, { type: 'unbekannt', amount: 5 }), /Zielart/);
  assert.throws(() => setGoal(s, ferien.id, { type: 'byDate', amount: 5000 }), /Datum/);
  assert.throws(() => setGoal(s, 'x', { type: 'monthly', amount: 5 }), /nicht gefunden/);
  assert.deepEqual(ferien.goal, { type: 'monthly', amount: 20000 }, 'ein Fehler ändert nichts');
  setGoal(s, ferien.id, { type: 'byDate', amount: 120000, dueDate: '2027-07-31', extra: 1 });
  assert.deepEqual(ferien.goal, { type: 'byDate', amount: 120000, dueDate: '2027-07-31' });
  setGoal(s, ferien.id, null);
  assert.equal(ferien.goal, null);
});

test('Monatsziel: fehlt, bis der Monatsbetrag zugewiesen ist', () => {
  const { s, miete } = setup();
  setGoal(s, miete.id, { type: 'monthly', amount: 150000 });
  let st = goalStatus(s, '2026-03', miete.id);
  assert.equal(st.missing, 150000); assert.equal(st.covered, false); assert.equal(st.progress, 0);
  setAssigned(s, '2026-03', miete.id, 100000);
  st = goalStatus(s, '2026-03', miete.id);
  assert.equal(st.missing, 50000); assert.ok(Math.abs(st.progress - 2 / 3) < 1e-9);
  setAssigned(s, '2026-03', miete.id, 150000);
  st = goalStatus(s, '2026-03', miete.id);
  assert.equal(st.missing, 0); assert.equal(st.covered, true); assert.equal(st.progress, 1);
  setAssigned(s, '2026-03', miete.id, 200000);
  assert.equal(goalStatus(s, '2026-03', miete.id).progress, 1, 'Fortschritt über 100 % wird auf 100 % begrenzt');
  assert.equal(goalStatus(s, '2026-04', miete.id).missing, 150000, 'im nächsten Monat gilt das Ziel neu');
});

test('Ziel bis Datum: nötiger Monatsbetrag, aufgerundet, Fälligkeitsmonat zählt mit', () => {
  const { s, giro, ferien } = setup();
  income(s, giro, '2026-01-25', 1000000);
  setGoal(s, ferien.id, { type: 'byDate', amount: 100000, dueDate: '2026-06-30' });
  // Januar bis Juni = 6 Monate: 100000 / 6 = 16666.67 -> 16667
  let st = goalStatus(s, '2026-01', ferien.id);
  assert.equal(st.monthsLeft, 6); assert.equal(st.need, 16667); assert.equal(st.missing, 16667);
  setAssigned(s, '2026-01', ferien.id, 16667);
  assert.equal(goalStatus(s, '2026-01', ferien.id).covered, true);
  // Februar: Vormonat 16667 vorhanden, noch 5 Monate: (100000-16667)/5 = 16666.6 -> 16667
  st = goalStatus(s, '2026-02', ferien.id);
  assert.equal(st.monthsLeft, 5); assert.equal(st.need, 16667); assert.equal(st.missing, 16667);
  // Wer im Februar nichts zuweist, muss danach mehr sparen: März = (100000-16667)/4
  assert.equal(goalStatus(s, '2026-03', ferien.id).need, Math.ceil(83333 / 4));
  // Letzter Monat: der ganze Rest
  setAssigned(s, '2026-02', ferien.id, 50000);
  st = goalStatus(s, '2026-06', ferien.id);
  assert.equal(st.monthsLeft, 1); assert.equal(st.need, 100000 - 66667);
  // Nach dem Fälligkeitsmonat: Rest wird sofort verlangt, nie negativ
  assert.equal(goalStatus(s, '2026-09', ferien.id).need, 33333);
  setAssigned(s, '2026-06', ferien.id, 33333);
  assert.equal(goalStatus(s, '2026-09', ferien.id).need, 0);
  assert.equal(goalStatus(s, '2026-09', ferien.id).covered, true);
});

test('Ziel bis Datum: Fortschritt ist Verfügbar im Verhältnis zum Ziel', () => {
  const { s, giro, ferien } = setup();
  income(s, giro, '2026-01-25', 500000);
  setGoal(s, ferien.id, { type: 'byDate', amount: 80000, dueDate: '2026-12-31' });
  setAssigned(s, '2026-01', ferien.id, 20000);
  assert.equal(goalStatus(s, '2026-01', ferien.id).progress, 0.25);
  addTransaction(s, { accountId: giro.id, date: '2026-01-28', payee: 'Reisebüro', categoryId: ferien.id, amount: -10000 });
  assert.equal(goalStatus(s, '2026-01', ferien.id).progress, 0.125, 'Ausgaben aus der Kategorie senken den Fortschritt');
});

test('Mindestbestand: fehlt, bis Verfügbar den Mindestbestand erreicht (Rollover zählt mit)', () => {
  const { s, giro, notgroschen } = setup();
  income(s, giro, '2026-01-25', 1000000);
  setGoal(s, notgroschen.id, { type: 'minimum', amount: 100000 });
  assert.equal(goalStatus(s, '2026-01', notgroschen.id).missing, 100000);
  setAssigned(s, '2026-01', notgroschen.id, 100000);
  assert.equal(goalStatus(s, '2026-01', notgroschen.id).covered, true);
  assert.equal(goalStatus(s, '2026-02', notgroschen.id).missing, 0, 'Bestand wird mitgenommen, nichts nachzuweisen');
  addTransaction(s, { accountId: giro.id, date: '2026-02-10', payee: 'Notfall', categoryId: notgroschen.id, amount: -30000 });
  const st = goalStatus(s, '2026-02', notgroschen.id);
  assert.equal(st.missing, 30000, 'nach der Ausgabe muss wieder aufgefüllt werden');
  assert.equal(st.progress, 0.7);
});

test('Ein Minus aus dem Vormonat zählt bei Zielen mit (wird nicht versteckt)', () => {
  const { s, giro, ferien } = setup();
  income(s, giro, '2026-01-25', 500000);
  addTransaction(s, { accountId: giro.id, date: '2026-01-10', payee: 'X', categoryId: ferien.id, amount: -5000 });
  setGoal(s, ferien.id, { type: 'minimum', amount: 20000 });
  assert.equal(goalStatus(s, '2026-02', ferien.id).missing, 25000);
  setGoal(s, ferien.id, { type: 'byDate', amount: 20000, dueDate: '2026-02-28' });
  assert.equal(goalStatus(s, '2026-02', ferien.id).need, 25000);
});

test('Zusammenfassung und Liste: ausgeblendete Kategorien und Kategorien ohne Ziel zählen nicht', () => {
  const { s, ferien, miete, notgroschen } = setup();
  setGoal(s, ferien.id, { type: 'monthly', amount: 10000 });
  setGoal(s, miete.id, { type: 'monthly', amount: 150000 });
  setGoal(s, notgroschen.id, { type: 'monthly', amount: 5000 });
  notgroschen.hidden = true;
  setAssigned(s, '2026-03', miete.id, 150000);
  const sum = goalSummary(s, '2026-03');
  assert.deepEqual(sum, { total: 2, open: 1, missing: 10000 });
  assert.deepEqual(goalStatuses(s, '2026-03').map((x) => x.category.name), ['Ferien', 'Miete']);
});

test('Alle Ziele füllen: weist der Reihe nach zu, soweit Zu verteilen reicht', () => {
  const { s, giro, ferien, miete, notgroschen } = setup();
  setGoal(s, ferien.id, { type: 'monthly', amount: 20000 });
  setGoal(s, miete.id, { type: 'monthly', amount: 150000 });
  setGoal(s, notgroschen.id, { type: 'monthly', amount: 30000 });
  income(s, giro, '2026-03-01', 180000);
  setAssigned(s, '2026-03', ferien.id, 5000);         // schon teilweise zugewiesen
  const before = monthView(s, '2026-03').toAssign;     // 175000
  const r = fundGoals(s, '2026-03');
  // Ferien braucht noch 15000, Miete 150000 -> zusammen 165000; Notgroschen bekommt den Rest 10000 (teilweise)
  assert.deepEqual(r, { given: before, full: 2, partial: 1, unfunded: 0, left: 0 });
  const v = monthView(s, '2026-03');
  assert.equal(v.assigned[ferien.id], 20000);
  assert.equal(v.assigned[miete.id], 150000);
  assert.equal(v.assigned[notgroschen.id], 10000);
  assert.equal(v.toAssign, 0);
  // Nochmal: es ist nichts mehr zu verteilen, nichts ändert sich
  assert.deepEqual(fundGoals(s, '2026-03'), { given: 0, full: 0, partial: 0, unfunded: 1, left: 0 });
});

test('Alle Ziele füllen: negatives Zu verteilen ändert nichts, gedeckte Ziele bleiben', () => {
  const { s, miete } = setup();
  setGoal(s, miete.id, { type: 'monthly', amount: 150000 });
  setAssigned(s, '2026-03', miete.id, 150000);
  assert.deepEqual(fundGoals(s, '2026-03'), { given: 0, full: 0, partial: 0, unfunded: 0, left: 0 });
  assert.equal(monthView(s, '2026-03').assigned[miete.id], 150000);
});

test('Migration: Daten aus Schema 1 laden; ungültige Ziele werden verworfen', () => {
  const old = { schema: 1, accounts: [], groups: [{ id: 'g', name: 'G', sort: 0, hidden: false }],
    categories: [{ id: 'c1', name: 'A', groupId: 'g', sort: 0, hidden: false, goal: null }, { id: 'c2', name: 'B', groupId: 'g', sort: 1, hidden: false, goal: { type: 'kaputt' } }],
    transactions: [], budgets: {}, scheduled: [], settings: {} };
  assert.equal(validateDocument({ app: 'budget', schema: 1, data: { ...old, categories: [old.categories[0]] } }), null);
  const s = migrate(old);
  assert.equal(s.schema, 2);
  assert.equal(s.categories[1].goal, null);
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: { ...old, categories: [{ ...old.categories[0], goal: { type: 'monthly', amount: -1 } }] } }), 'Ungültiges Sparziel in einer Kategorie.');
  assert.match(validateDocument({ app: 'budget', schema: 3, data: old }), /neueren Version/);
});
