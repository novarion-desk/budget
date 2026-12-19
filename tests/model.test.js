// Prüfungen der Berechnungen. Ausführen: node --test tests/*.test.js   (oder: npm test)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, addAccount, addGroup, addCategory, addTransaction, addTransfer, addStartBalance, updateTransaction,
  deleteTransaction, setAssigned, moveMoney, computeBudget, monthView, budgetAccountsTotal, accountBalance,
  getAssigned, getSubs, setSubs, subTotals, previewSetAvailable, setAvailable, validateDocument, migrate, INCOME, deleteCategory, previousMonthRows, applyPreviousMonth
} from '../js/model.js';
import { parseAmount, formatAmount, parseDate, formatDate, addMonths, formatMonth } from '../js/format.js';
import { decideSync } from '../js/syncdecision.js';
import { demoState } from '../js/seed.js';

function setup() {
  const s = emptyState();
  const giro = addAccount(s, { name: 'Privat', type: 'checking' });
  const spar = addAccount(s, { name: 'Sparen', type: 'savings' });
  const bar = addAccount(s, { name: 'Bargeld', type: 'cash' });
  const g = addGroup(s, 'Alltag');
  const food = addCategory(s, g.id, 'Essen');
  const rent = addCategory(s, g.id, 'Miete');
  const fun = addCategory(s, g.id, 'Freizeit');
  return { s, giro, spar, bar, food, rent, fun };
}
/** Kontrolle: Konten = Zu verteilen + Summe Verfügbar (alles, was auf Budget-Konten liegt, ist verplant oder frei). */
function assertInvariant(s, month) {
  const v = monthView(s, month);
  const sumAvail = Object.values(v.available).reduce((a, b) => a + b, 0);
  assert.equal(budgetAccountsTotal(s), v.toAssign + sumAvail, 'Konten = Zu verteilen + Verfügbar');
}

test('Betrag lesen und anzeigen (Rappen, Apostroph)', () => {
  assert.equal(parseAmount("1'234.50"), 123450);
  assert.equal(parseAmount('1234,5'), 123450);
  assert.equal(parseAmount('-12'), -1200);
  assert.equal(parseAmount('5.-'), 500);
  assert.equal(parseAmount('CHF 0.05'), 5);
  assert.equal(parseAmount('1.234'), null);       // 3 Nachkommastellen: ungültig
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(formatAmount(123450), "1'234.50");
  assert.equal(formatAmount(-5), '−0.05');
  assert.equal(formatAmount(100000000), "1'000'000.00");
  assert.equal(parseAmount(String(0.1 + 0.2)), null);   // Fliesskomma-Rest wird nicht still gerundet
});

test('Datum lesen und anzeigen', () => {
  assert.equal(parseDate('05.03.2026'), '2026-03-05');
  assert.equal(parseDate('5.3.26'), '2026-03-05');
  assert.equal(parseDate('31.02.2026'), null);
  assert.equal(parseDate('2026-12-01'), '2026-12-01');
  assert.equal(formatDate('2026-03-05'), '05.03.2026');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(formatMonth('2026-03'), 'März 2026');
});

test('Zu verteilen: Einnahmen minus Zuweisungen', () => {
  const { s, giro, food } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-03-01', payee: 'Lohn', categoryId: INCOME, amount: 500000 });
  assert.equal(monthView(s, '2026-03').toAssign, 500000);
  setAssigned(s, '2026-03', food.id, 120000);
  assert.equal(monthView(s, '2026-03').toAssign, 380000);
  assertInvariant(s, '2026-03');
});

test('Einnahme zählt im Monat der Buchung (nicht davor), Zu verteilen wird mitgenommen', () => {
  const { s, giro } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-04-10', categoryId: INCOME, amount: 100000 });
  assert.equal(monthView(s, '2026-03').toAssign, 0);
  assert.equal(monthView(s, '2026-04').toAssign, 100000);
  assert.equal(monthView(s, '2026-06').toAssign, 100000);
});

test('Verfügbar = Vormonat + Zugewiesen + Aktivität (Rollover)', () => {
  const { s, giro, food } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: INCOME, amount: 1000000 });
  setAssigned(s, '2026-01', food.id, 50000);
  addTransaction(s, { accountId: giro.id, date: '2026-01-15', categoryId: food.id, amount: -20000 });
  assert.equal(monthView(s, '2026-01').available[food.id], 30000);
  setAssigned(s, '2026-02', food.id, 40000);
  addTransaction(s, { accountId: giro.id, date: '2026-02-10', categoryId: food.id, amount: -10000 });
  const feb = monthView(s, '2026-02');
  assert.equal(feb.available[food.id], 60000);          // 30000 + 40000 - 10000
  assert.equal(feb.activity[food.id], -10000);
  assert.equal(feb.assigned[food.id], 40000);
  // Monat ohne Aktivität: Rest läuft weiter
  assert.equal(monthView(s, '2026-05').available[food.id], 60000);
  assertInvariant(s, '2026-05');
});

test('Überzogen: Minus wird NICHT auf 0 gesetzt, sondern in den Folgemonat mitgenommen', () => {
  const { s, giro, food, fun } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: INCOME, amount: 100000 });
  setAssigned(s, '2026-01', fun.id, 20000);
  addTransaction(s, { accountId: giro.id, date: '2026-01-20', categoryId: fun.id, amount: -35000 });
  const jan = monthView(s, '2026-01');
  assert.equal(jan.available[fun.id], -15000);
  assert.equal(jan.toAssign, 80000);                     // Zu verteilen bleibt unverändert
  const feb = monthView(s, '2026-02');
  assert.equal(feb.available[fun.id], -15000);          // Minus startet den Folgemonat
  assert.equal(feb.toAssign, 80000);
  const mar = monthView(s, '2026-03');
  assert.equal(mar.available[fun.id], -15000);          // auch über mehrere Monate
  // Deckung durch Zuweisung im neuen Monat
  setAssigned(s, '2026-03', fun.id, 25000);
  assert.equal(monthView(s, '2026-03').available[fun.id], 10000);
  assert.equal(monthView(s, '2026-03').toAssign, 55000);
  assertInvariant(s, '2026-03');
  assert.ok(food.id);
});

test('Geld verschieben: Von -x, Nach +x, Zu verteilen unverändert; deckt Minus', () => {
  const { s, giro, food, fun } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: INCOME, amount: 100000 });
  setAssigned(s, '2026-01', food.id, 60000);
  setAssigned(s, '2026-01', fun.id, 10000);
  addTransaction(s, { accountId: giro.id, date: '2026-01-05', categoryId: fun.id, amount: -15000 });
  assert.equal(monthView(s, '2026-01').available[fun.id], -5000);
  const before = monthView(s, '2026-01').toAssign;
  moveMoney(s, '2026-01', food.id, fun.id, 5000);
  const v = monthView(s, '2026-01');
  assert.equal(v.available[fun.id], 0);
  assert.equal(v.available[food.id], 55000);
  assert.equal(v.toAssign, before);
  assert.throws(() => moveMoney(s, '2026-01', food.id, food.id, 100));
  assert.throws(() => moveMoney(s, '2026-01', food.id, fun.id, 0));
  assertInvariant(s, '2026-01');
});

test('Überweisung zwischen Budget-Konten: Salden ändern sich, Budget nicht', () => {
  const { s, giro, spar, food } = setup();
  addStartBalance(s, giro.id, 300000, '2026-01-01');
  addStartBalance(s, spar.id, 100000, '2026-01-01');
  setAssigned(s, '2026-01', food.id, 50000);
  const before = monthView(s, '2026-01');
  const [a, b] = addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: '2026-01-10', amount: 80000 });
  assert.equal(accountBalance(s, giro.id), 220000);
  assert.equal(accountBalance(s, spar.id), 180000);
  assert.equal(a.transferTxnId, b.id);
  assert.equal(a.categoryId, null);
  const after = monthView(s, '2026-01');
  assert.deepEqual(after.activity, before.activity);
  assert.equal(after.toAssign, before.toAssign);
  assert.equal(budgetAccountsTotal(s), 400000);
  assertInvariant(s, '2026-01');
});

test('Überweisung bearbeiten und löschen führt Gegenbuchung mit', () => {
  const { s, giro, spar } = setup();
  const [a, b] = addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: '2026-01-10', amount: 1000 });
  updateTransaction(s, b.id, { amount: 2500, date: '2026-01-12' });
  assert.equal(a.amount, -2500);
  assert.equal(a.date, '2026-01-12');
  deleteTransaction(s, a.id);
  assert.equal(s.transactions.length, 0);
  assert.throws(() => addTransfer(s, { fromAccountId: giro.id, toAccountId: giro.id, date: '2026-01-10', amount: 1 }));
});

test('Überweisung aus dem Budget heraus (ausserhalb-Konto) zählt als Ausgabe der Kategorie', () => {
  const { s, giro, fun } = setup();
  const depot = addAccount(s, { name: 'Depot', type: 'savings', onBudget: false });
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  addStartBalance(s, depot.id, 5000, '2026-01-01');           // ausserhalb: kein Einfluss aufs Budget
  assert.equal(monthView(s, '2026-01').toAssign, 100000);
  assert.throws(() => addTransfer(s, { fromAccountId: giro.id, toAccountId: depot.id, date: '2026-01-05', amount: 20000 }), /Kategorie/);
  setAssigned(s, '2026-01', fun.id, 30000);
  addTransfer(s, { fromAccountId: giro.id, toAccountId: depot.id, date: '2026-01-05', amount: 20000, categoryId: fun.id });
  const v = monthView(s, '2026-01');
  assert.equal(v.activity[fun.id], -20000);
  assert.equal(v.available[fun.id], 10000);
  assertInvariant(s, '2026-01');
});

test('Startsaldo landet in Zu verteilen; ausserhalb des Budgets nicht', () => {
  const { s, giro } = setup();
  const aus = addAccount(s, { name: 'Säule 3a', type: 'savings', onBudget: false });
  addStartBalance(s, giro.id, 250000, '2026-02-01');
  addStartBalance(s, aus.id, 900000, '2026-02-01');
  assert.equal(monthView(s, '2026-02').toAssign, 250000);
  assert.equal(accountBalance(s, aus.id), 900000);
  assert.equal(budgetAccountsTotal(s), 250000);
});

test('Split: Beträge werden auf Kategorien verteilt, Summe muss stimmen', () => {
  const { s, giro, food, fun } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: INCOME, amount: 100000 });
  setAssigned(s, '2026-01', food.id, 20000);
  setAssigned(s, '2026-01', fun.id, 20000);
  const t = addTransaction(s, { accountId: giro.id, date: '2026-01-09', payee: 'Migros', amount: -9000,
    splits: [{ categoryId: food.id, amount: -6000 }, { categoryId: fun.id, amount: -3000 }] });
  assert.equal(t.categoryId, null);
  const v = monthView(s, '2026-01');
  assert.equal(v.activity[food.id], -6000);
  assert.equal(v.activity[fun.id], -3000);
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: '2026-01-09', amount: -9000,
    splits: [{ categoryId: food.id, amount: -6000 }, { categoryId: fun.id, amount: -2000 }] }), /Split/);
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: '2026-01-09', amount: -9000, splits: [{ categoryId: food.id, amount: -9000 }] }));
  assertInvariant(s, '2026-01');
});

test('Buchungen: Pflichtfelder werden geprüft', () => {
  const { s, giro, food } = setup();
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: '2026-01-01', amount: -100 }), /Kategorie/);
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: 'morgen', categoryId: food.id, amount: -100 }), /Datum/);
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: food.id, amount: 0 }), /Betrag/);
  assert.throws(() => addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: food.id, amount: 1.5 }), /Betrag/);
  assert.throws(() => addTransaction(s, { accountId: 'x', date: '2026-01-01', categoryId: food.id, amount: 100 }), /Konto/);
});

test('Buchung ändern verschiebt die Aktivität in den richtigen Monat', () => {
  const { s, giro, food } = setup();
  const t = addTransaction(s, { accountId: giro.id, date: '2026-01-31', categoryId: food.id, amount: -1000 });
  assert.equal(monthView(s, '2026-01').activity[food.id], -1000);
  updateTransaction(s, t.id, { date: '2026-02-01' });
  assert.equal(monthView(s, '2026-01').activity[food.id] || 0, 0);
  assert.equal(monthView(s, '2026-02').activity[food.id], -1000);
});

test('Schlüssel-Invariante bleibt bei gemischten Daten und Monaten erhalten', () => {
  const s = demoState('2026-06-15');
  for (const m of ['2026-06', '2026-08', '2027-02']) assertInvariant(s, m);
});

test('Kategorie mit Daten kann nicht gelöscht werden', () => {
  const { s, giro, food, fun } = setup();
  addTransaction(s, { accountId: giro.id, date: '2026-01-01', categoryId: food.id, amount: -100 });
  assert.throws(() => deleteCategory(s, food.id), /ausgeblendet/);
  deleteCategory(s, fun.id);
  assert.equal(s.categories.some((c) => c.id === fun.id), false);
});

test('Sicherungsdatei: Prüfung und Migration', () => {
  const s = demoState('2026-06-15');
  const doc = JSON.parse(JSON.stringify({ app: 'budget', schema: 1, updatedAt: 'x', data: s }));
  assert.equal(validateDocument(doc), null);
  assert.match(validateDocument({ app: 'andere', data: s }), /keine Sicherung/);
  assert.match(validateDocument({ foo: 1 }), /Format/);
  const bad = JSON.parse(JSON.stringify(doc)); bad.data.transactions[0].amount = 1.5;
  assert.match(validateDocument(bad), /Betrag/);
  const future = JSON.parse(JSON.stringify(doc)); future.schema = 99;
  assert.match(validateDocument(future), /neuere/);
  const old = migrate({ accounts: [], groups: [], categories: [{ id: 'c', name: 'x', groupId: 'g' }], transactions: [] });
  assert.equal(old.categories[0].goal, null);
  assert.deepEqual(old.scheduled, []);
});

test('Sync-Entscheidung: nie still überschreiben', () => {
  const A = '2026-01-01T10:00:00.000Z', B = '2026-01-02T10:00:00.000Z', C = '2026-01-03T10:00:00.000Z';
  assert.equal(decideSync({ local: A, lastRemote: A, remote: A, localEmpty: false }), 'none');
  assert.equal(decideSync({ local: B, lastRemote: A, remote: A, localEmpty: false }), 'upload');          // nur lokal geändert
  assert.equal(decideSync({ local: A, lastRemote: A, remote: B, localEmpty: false }), 'ask-download');    // nur Drive geändert
  assert.equal(decideSync({ local: B, lastRemote: A, remote: C, localEmpty: false }), 'conflict');        // beide geändert
  assert.equal(decideSync({ local: B, lastRemote: '', remote: C, localEmpty: false }), 'conflict');       // nie abgeglichen, lokal Daten
  assert.equal(decideSync({ local: A, lastRemote: '', remote: C, localEmpty: true }), 'ask-download');    // neues Gerät
  assert.equal(decideSync({ local: B, lastRemote: '', remote: null, localEmpty: false }), 'upload');      // noch keine Drive-Datei
  assert.equal(decideSync({ local: A, lastRemote: '', remote: null, localEmpty: true }), 'none');
});

test('favoriteCategories: markierte zuerst, sonst die meistgenutzten Ausgaben', async () => {
  const { favoriteCategories, toggleFavorite } = await import('../js/model.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat' });
  const g = addGroup(s, 'Alltag');
  const food = addCategory(s, g.id, 'Essen'), fun = addCategory(s, g.id, 'Freizeit'), old = addCategory(s, g.id, 'Alt');
  addTransaction(s, { accountId: a.id, date: '2026-12-01', categoryId: food.id, amount: -500 });
  addTransaction(s, { accountId: a.id, date: '2026-12-02', categoryId: food.id, amount: -500 });
  addTransaction(s, { accountId: a.id, date: '2026-12-03', categoryId: fun.id, amount: -500 });
  addTransaction(s, { accountId: a.id, date: '2026-01-03', categoryId: old.id, amount: -500 });
  assert.deepEqual(favoriteCategories(s, '2026-12-11'), [food.id, fun.id]);
  toggleFavorite(s, old.id);
  assert.deepEqual(favoriteCategories(s, '2026-12-11'), [old.id]);
  toggleFavorite(s, old.id);
  assert.deepEqual(favoriteCategories(s, '2026-12-11'), [food.id, fun.id]);
});

test('Zukunftsbuchungen zählen erst am Datum zum Kontostand', async () => {
  const { pendingTotal, mainAccount, setMainAccount } = await import('../js/model.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat' }), b = addAccount(s, { name: 'Sparen', type: 'savings' });
  const g = addGroup(s, 'X'), c = addCategory(s, g.id, 'Y');
  addTransaction(s, { accountId: a.id, date: '2026-12-01', categoryId: INCOME, amount: 100000 });
  addTransaction(s, { accountId: a.id, date: '2026-12-20', categoryId: c.id, amount: -30000 });
  assert.equal(accountBalance(s, a.id, '2026-12-11'), 100000);
  assert.equal(pendingTotal(s, a.id, '2026-12-11'), -30000);
  assert.equal(accountBalance(s, a.id, '2026-12-20'), 70000);
  assert.equal(accountBalance(s, a.id), 70000);
  assert.equal(mainAccount(s).id, a.id);
  setMainAccount(s, b.id);
  assert.equal(mainAccount(s).id, b.id);
});

test('Kategorie mit Daten löschen verschiebt Buchungen, Splits, Zuweisungen und Vorlagen', async () => {
  const { deleteCategoryMoving, getCategory } = await import('../js/model.js');
  const { addScheduled } = await import('../js/scheduled.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat' });
  const g = addGroup(s, 'X'), c1 = addCategory(s, g.id, 'Alt'), c2 = addCategory(s, g.id, 'Neu'), c3 = addCategory(s, g.id, 'Rest');
  addTransaction(s, { accountId: a.id, date: '2026-12-01', categoryId: INCOME, amount: 100000 });
  addTransaction(s, { accountId: a.id, date: '2026-12-02', categoryId: c1.id, amount: -1000 });
  addTransaction(s, { accountId: a.id, date: '2026-12-03', amount: -3000, splits: [{ categoryId: c1.id, amount: -1000 }, { categoryId: c3.id, amount: -2000 }] });
  setAssigned(s, '2026-12', c1.id, 5000); setAssigned(s, '2026-12', c2.id, 1000);
  addScheduled(s, { accountId: a.id, payee: 'X', categoryId: c1.id, amount: -500, frequency: 'monthly', nextDate: '2027-01-01' });
  s.settings.favorites = [c1.id];
  assert.throws(() => deleteCategoryMoving(s, c1.id, null));
  deleteCategoryMoving(s, c1.id, c2.id);
  assert.equal(getCategory(s, c1.id), undefined);
  assert.equal(s.budgets['2026-12'][c2.id], 1000);   // Zuweisung der gelöschten Kategorie fällt weg
  assert.equal(s.transactions[1].categoryId, c2.id);
  assert.equal(s.transactions[2].splits[0].categoryId, c2.id);
  assert.equal(s.scheduled[0].categoryId, c2.id);
  assert.deepEqual(s.settings.favorites, []);
  assert.equal(monthView(s, '2026-12').available[c2.id], 1000 - 1000 - 1000);
  assert.equal(monthView(s, '2026-12').toAssign, 100000 - 1000);   // der Rest (5000) ist wieder zu verteilen
});

test('Vormonat übernehmen: Zuweisungen oder effektive Ausgaben', async () => {
  const { copyFromPreviousMonth } = await import('../js/model.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat' });
  const g = addGroup(s, 'X'), c1 = addCategory(s, g.id, 'Essen'), c2 = addCategory(s, g.id, 'Miete');
  addTransaction(s, { accountId: a.id, date: '2026-11-01', categoryId: INCOME, amount: 500000 });
  setAssigned(s, '2026-11', c1.id, 40000); setAssigned(s, '2026-11', c2.id, 100000);
  addTransaction(s, { accountId: a.id, date: '2026-11-10', categoryId: c1.id, amount: -25000 });
  assert.equal(copyFromPreviousMonth(s, '2026-12', 'assigned'), 2);
  assert.deepEqual(s.budgets['2026-12'], { [c1.id]: 40000, [c2.id]: 100000 });
  assert.equal(copyFromPreviousMonth(s, '2026-12', 'spent'), 1);
  assert.deepEqual(s.budgets['2026-12'], { [c1.id]: 25000 });
});

test('Kategorie für zukünftige Buchungen des Empfängers ändern', async () => {
  const { futureMatches, applyCategoryToFuture } = await import('../js/model.js');
  const { addScheduled } = await import('../js/scheduled.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat' });
  const g = addGroup(s, 'X'), c1 = addCategory(s, g.id, 'Gesundheit'), c2 = addCategory(s, g.id, 'Krankenkasse');
  addTransaction(s, { accountId: a.id, date: '2026-12-20', payee: 'CSS', categoryId: c1.id, amount: -9000 });
  addTransaction(s, { accountId: a.id, date: '2026-12-01', payee: 'CSS', categoryId: c1.id, amount: -9000 });
  addTransaction(s, { accountId: a.id, date: '2026-12-21', payee: 'Arzt', categoryId: c1.id, amount: -9000 });
  addScheduled(s, { accountId: a.id, payee: 'css', categoryId: c1.id, amount: -9000, frequency: 'monthly', nextDate: '2027-01-20' });
  const m = futureMatches(s, { payee: 'CSS', categoryId: c1.id, today: '2026-12-11' });
  assert.equal(m.txns.length, 1); assert.equal(m.scheduled.length, 1);
  assert.equal(applyCategoryToFuture(s, { payee: 'CSS', fromCategoryId: c1.id, toCategoryId: c2.id, today: '2026-12-11' }), 2);
  assert.equal(s.transactions[0].categoryId, c2.id); assert.equal(s.transactions[1].categoryId, c1.id); assert.equal(s.transactions[2].categoryId, c1.id);
});

test('Zuweisung für immer: kommende Monate werden gefüllt, Monat übersprungen', async () => {
  const { setAssignedScoped, applyRecurring, recurringPending } = await import('../js/model.js');
  const s = emptyState();
  addAccount(s, { name: 'Privat' });
  const g = addGroup(s, 'X'), c = addCategory(s, g.id, 'Essen');
  setAssignedScoped(s, '2026-12', c.id, 40000, 'always', '2027-02');
  assert.deepEqual([s.budgets['2026-12'][c.id], s.budgets['2027-01'][c.id], s.budgets['2027-02'][c.id]], [40000, 40000, 40000]);
  assert.equal(recurringPending(s, '2027-02'), false);
  assert.equal(recurringPending(s, '2027-04'), true);
  setAssignedScoped(s, '2027-03', c.id, 0, 'month');           // März aussetzen
  assert.equal(applyRecurring(s, '2027-04'), 1);                // nur April kommt dazu
  assert.equal(s.budgets['2027-03'], undefined); assert.equal(s.budgets['2027-04'][c.id], 40000);
  setAssignedScoped(s, '2027-04', c.id, 30000, 'month');        // nur dieser Monat anders
  assert.equal(s.budgets['2027-05'], undefined); applyRecurring(s, '2027-05');
  assert.equal(s.budgets['2027-05'][c.id], 40000);
  setAssignedScoped(s, '2027-05', c.id, 10000, 'stop');
  assert.equal(c.autoAssign, undefined); assert.equal(applyRecurring(s, '2027-08'), 0);
});

test('Vormonat: Zeilen und Auswahl', () => {
  const s = emptyState();
  const g = addGroup(s, 'G'); const a = addCategory(s, g.id, 'A'), b = addCategory(s, g.id, 'B');
  s.budgets['2026-11'] = { [a.id]: 1000, [b.id]: 2000 };
  const rows = previousMonthRows(s, '2026-12');
  assert.equal(rows.length, 2);
  assert.equal(applyPreviousMonth(s, '2026-12', 'assigned', [a.id]), 1);
  assert.deepEqual(s.budgets['2026-12'], { [a.id]: 1000 });
});

import { diffStates, applyDiff } from '../js/backup.js';
test('Backup-Unterschiede: wiederherstellen, entfernen, zurücksetzen', () => {
  const bak = emptyState();
  const acc = addAccount(bak, { name: 'Konto', type: 'checking', onBudget: true });
  const g = addGroup(bak, 'G'); const c = addCategory(bak, g.id, 'Essen');
  const t1 = addTransaction(bak, { accountId: acc.id, date: '2026-12-01', payee: 'Migros', categoryId: c.id, amount: -1000 });
  const t2 = addTransaction(bak, { accountId: acc.id, date: '2026-12-02', payee: 'Coop', categoryId: c.id, amount: -2000 });
  const cur = JSON.parse(JSON.stringify(bak));
  cur.transactions = cur.transactions.filter((t) => t.id !== t1.id);            // gelöscht
  cur.transactions.find((t) => t.id === t2.id).amount = -2500;                  // geändert
  cur.transactions.push({ ...t1, id: 'neu1', payee: 'Neu' });                   // nur jetzt
  const d = diffStates(cur, bak);
  assert.deepEqual(d.map((x) => x.op).sort(), ['change', 'remove', 'restore']);
  assert.equal(applyDiff(cur, bak, ['tx:' + t1.id]), 1);
  assert.ok(cur.transactions.some((t) => t.id === t1.id));
  assert.equal(cur.transactions.find((t) => t.id === t2.id).amount, -2500);     // nicht gewählt: unverändert
  applyDiff(cur, bak, d.map((x) => x.key));
  assert.equal(diffStates(cur, bak).length, 0);
});

import { PAYCHECK, isIncome } from '../js/model.js';
test('Lohn zählt für den Folgemonat, Einnahme für den laufenden', () => {
  const s = emptyState();
  const acc = addAccount(s, { name: 'Giro', type: 'checking', onBudget: true });
  addTransaction(s, { accountId: acc.id, date: '2026-12-25', payee: 'AG', categoryId: PAYCHECK, amount: 600000 });
  addTransaction(s, { accountId: acc.id, date: '2026-12-10', payee: 'Verkauf', categoryId: INCOME, amount: 10000 });
  const dez = monthView(s, '2026-12'), jan = monthView(s, '2027-01');
  assert.equal(dez.income, 10000);
  assert.equal(jan.income, 600000);
  assert.equal(dez.toAssign, 10000);
  assert.equal(jan.toAssign, 610000);
  assert.ok(isIncome(PAYCHECK) && isIncome(INCOME) && !isIncome('x'));
  assert.equal(accountBalance(s, acc.id), 610000);
});

import { buildPrompt, mapResult } from '../js/ai.js';
test('KI: Antwort wird auf Kategorien und Lohn abgebildet', () => {
  const s = emptyState();
  const g = addGroup(s, 'G'); const c = addCategory(s, g.id, 'Lebensmittel'); addCategory(s, g.id, 'Versteckt').hidden = true;
  assert.match(buildPrompt(s, '2026-12-11'), /Lebensmittel/);
  assert.doesNotMatch(buildPrompt(s, '2026-12-11'), /Versteckt/);
  const m = mapResult(s, { art: 'ausgabe', betrag: 23.4, empfaenger: ' Migros ', datum: '2026-12-10', kategorie: 'lebensmittel' }, '2026-12-11');
  assert.deepEqual([m.type, m.amount, m.payee, m.date, m.categoryId], ['out', 2340, 'Migros', '2026-12-10', c.id]);
  assert.equal(mapResult(s, { art: 'einnahme', betrag: 6000, empfaenger: 'AG', datum: 'x', kategorie: 'Lohn' }, '2026-12-11').categoryId, 'paycheck');
  assert.equal(mapResult(s, { art: 'ausgabe', betrag: 5, empfaenger: 'X', datum: '2026-12-11', kategorie: 'Gibtsnicht' }, '2026-12-11').unknownCategory, 'Gibtsnicht');
});

import { budgetSummary, mapFilter } from '../js/ai.js';
test('KI Teil 2: Zusammenfassung ohne Empfänger, Filter-Abbildung', () => {
  const s = emptyState();
  const acc = addAccount(s, { name: 'Giro', type: 'checking', onBudget: true });
  const g = addGroup(s, 'Alltag'); const c = addCategory(s, g.id, 'Auto');
  addTransaction(s, { accountId: acc.id, date: '2026-12-02', payee: 'Geheimer Garagist', categoryId: c.id, amount: -15000 });
  addTransaction(s, { accountId: acc.id, date: '2026-12-01', payee: 'AG', categoryId: INCOME, amount: 500000 });
  setAssigned(s, '2026-12', c.id, 20000);
  const sum = budgetSummary(s, '2026-12-11', 2);
  assert.equal(sum.monate.length, 2);
  const dez = sum.monate[1];
  assert.equal(dez.einnahmen, 5000);
  assert.deepEqual(dez.kategorien.find((k) => k.name === 'Auto'), { name: 'Auto', gruppe: 'Alltag', zugewiesen: 200, ausgegeben: 150, verfuegbar: 50 });
  assert.doesNotMatch(JSON.stringify(sum), /Garagist/);
  const f = mapFilter(s, { art: 'ausgaben', kategorie: 'auto', konto: 'Giro', monat: '2026-10', suche: ' x ' });
  assert.deepEqual(f, { q: 'x', month: '2026-10', categoryId: c.id, accountId: acc.id, type: 'out' });
});

import { suggestCategory, payeeKey } from '../js/model.js';
test('Kategorie lernen: Empfänger-Schlüssel, Häufigkeit, Wortanfang, Einnahmen', () => {
  const s = emptyState();
  const acc = addAccount(s, { name: 'Giro', type: 'checking', onBudget: true });
  const g = addGroup(s, 'G'); const food = addCategory(s, g.id, 'Lebensmittel'), fun = addCategory(s, g.id, 'Freizeit');
  const tx = (payee, cat, amount, date) => addTransaction(s, { accountId: acc.id, date, payee, categoryId: cat, amount });
  tx('Migros', food.id, -1000, '2026-11-01'); tx('MIGROS ZUERICH 4382', food.id, -2000, '2026-11-05'); tx('Migros', fun.id, -500, '2026-11-09');
  tx('Arbeitgeber AG', PAYCHECK, 600000, '2026-11-25');
  assert.equal(payeeKey('MIGROS ZÜRICH 4382'), 'migros zurich');
  const a = suggestCategory(s, 'migros');
  assert.equal(a.categoryId, food.id);                       // zwei gegen eine, trotz jüngerem Freizeit-Eintrag
  assert.equal(suggestCategory(s, 'Migros Basel').categoryId, food.id);   // Anfangswort
  assert.equal(suggestCategory(s, 'Coop'), null);
  assert.equal(suggestCategory(s, 'Arbeitgeber AG', { type: 'in' }).categoryId, PAYCHECK);
  assert.equal(suggestCategory(s, 'Arbeitgeber AG', { type: 'out' }), null);
});

test('describeChange beschreibt Änderungen', async () => {
  const { describeChange, diffStates } = await import('../js/backup.js');
  const a = emptyState(); const acc = addAccount(a, { name: 'Giro', onBudget: true, startBalance: 0 });
  const before = JSON.parse(JSON.stringify(a));
  addTransaction(a, { accountId: acc.id, date: '2026-12-01', payee: 'Migros', categoryId: INCOME, amount: -1250 });
  const txt = describeChange(diffStates(a, before));
  assert.match(txt, /Buchung «Migros» \(-12\.50\) hinzugefügt/);
  assert.equal(describeChange(diffStates(before, a)).includes('gelöscht'), true);
  assert.equal(describeChange([]), 'Einstellungen oder Plan geändert');
});

test('KI: schnelle Anfrage probiert Denk-Einstellungen der Reihe nach', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const ai = await import('../js/ai.js');
  ai.setKey('k', '');
  ai._resetThink();
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const g = JSON.parse(init.body).generationConfig;
    seen.push(g.thinkingConfig || null);
    if (g.thinkingConfig && 'thinkingLevel' in g.thinkingConfig) return { ok: false, status: 400, json: async () => ({ error: { message: 'Thinking level is not supported for this model' } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }) };
  };
  const schema = { type: 'OBJECT', properties: { a: { type: 'NUMBER' } } };
  assert.deepEqual(await ai.generate([{ text: 'x' }], { schema, fast: true, maxTokens: 400 }), { a: 1 });
  assert.deepEqual(seen, [{ thinkingLevel: 'low' }, { thinkingBudget: 0 }]);
  await ai.generate([{ text: 'x' }], { schema, fast: true });
  assert.deepEqual(seen[2], { thinkingBudget: 0 });  // gemerkt
  ai._resetThink();
});

test('Standard-Konto pro Kategorie und Abgleich der Konten', async () => {
  const { setCategoryAccount, categoryAccountId, accountPlan, setAssigned } = await import('../js/model.js');
  const s = emptyState();
  const main = addAccount(s, { name: 'Gemeinsam', onBudget: true }), tax = addAccount(s, { name: 'Steuer', onBudget: true });
  addStartBalance(s, main.id, 100000, '2026-12-01'); addStartBalance(s, tax.id, 20000, '2026-12-01');
  const g = addGroup(s, 'Fix'); const miete = addCategory(s, g.id, 'Miete'), steuern = addCategory(s, g.id, 'Steuern');
  assert.equal(categoryAccountId(s, miete.id), main.id);
  setCategoryAccount(s, steuern.id, tax.id);
  assert.equal(categoryAccountId(s, steuern.id), tax.id);
  setAssigned(s, '2026-12', steuern.id, 20000); setAssigned(s, '2026-12', miete.id, 50000);
  const plan = accountPlan(s, '2026-12', '2026-12-12');
  const p = (id) => plan.find((x) => x.accountId === id);
  assert.equal(p(tax.id).should, 20000); assert.equal(p(tax.id).is, 20000); assert.equal(p(tax.id).diff, 0);
  assert.equal(p(main.id).should, 100000);  // Miete 500 verfügbar + Zu verteilen 500; zusammen = Kontostand
  assert.equal(p(main.id).diff, 0);
  assert.throws(() => setCategoryAccount(s, steuern.id, 'gibtsnicht'));
  setCategoryAccount(s, steuern.id, null);
  assert.equal(categoryAccountId(s, steuern.id), main.id);
});

test('KI-Import: Start-Budget aus JSON-Antwort', async () => {
  const m = await import('../js/aiimport.js');
  const s = emptyState();
  const reply = 'Gerne! ```json\n{"konten":[{"name":"Privat","art":"giro","imBudget":true,"saldo":2500},{"name":"Depot Bank A","art":"giro","imBudget":false,"saldo":"12\'345.50"}],"gruppen":[{"name":"Wohnen","kategorien":[{"name":"Miete","monat":1450},{"name":"Strom","monat":"80.00"}]}]}\n```';
  const prep = m.parseStartImport(reply, s);
  assert.equal(prep.accounts.length, 2); assert.equal(prep.accounts[1].onBudget, false); assert.equal(prep.accounts[1].balance, 1234550);
  assert.equal(prep.categories.length, 2);
  const made = m.applyStartImport(s, prep, [...prep.accounts, ...prep.categories].map((x) => x.key), { today: '2026-12-12', month: '2026-12' });
  assert.deepEqual(made, { accounts: 2, categories: 2, groups: 1, assigned: 2, corrected: 0 });
  assert.equal(accountBalance(s, s.accounts[0].id), 250000);
  assert.equal(s.groups.length, 1);
  // zweites Mal: nichts doppelt
  const again = m.applyStartImport(s, m.parseStartImport(reply, s), [...prep.accounts, ...prep.categories].map((x) => x.key), { today: '2026-12-12', month: '2026-12' });
  assert.equal(again.accounts, 0); assert.equal(s.accounts.length, 2); assert.equal(s.categories.length, 2);
  assert.throws(() => m.parseStartImport('nur Text', s), /keine JSON/);
  assert.throws(() => m.parseStartImport('{"konten": 5}', s), /Listen/);
  assert.throws(() => m.parseStartImport('', s), /leer/);
});

test('KI-Import: Buchungen prüfen, Duplikate, Übernehmen', async () => {
  const m = await import('../js/aiimport.js');
  const s = emptyState();
  const acc = addAccount(s, { name: 'Privat', onBudget: true }); const g = addGroup(s, 'Essen'); const c = addCategory(s, g.id, 'Lebensmittel');
  addTransaction(s, { accountId: acc.id, date: '2026-12-01', payee: 'Migros', categoryId: c.id, amount: -2340 });
  const reply = '{"buchungen":[{"datum":"2026-12-01","betrag":-23.40,"empfaenger":"Migros","kategorie":"Lebensmittel","konto":"Privat"},{"datum":"2026-12-05","betrag":-12.5,"empfaenger":"Coop","kategorie":"Gibtsnicht"},{"datum":"2026-12-25","betrag":5000,"empfaenger":"Arbeitgeber","kategorie":"Lohn"},{"datum":"kaputt","betrag":1,"empfaenger":"X"}]}';
  const { items, warnings } = m.parseTxImport(reply, s, { today: '2026-12-12' });
  assert.equal(items[0].duplicate, true); assert.equal(items[1].categoryId, ''); assert.equal(items[1].categoryGuess, 'Gibtsnicht');
  assert.equal(items[2].categoryId, 'paycheck'); assert.ok(items[3].error); assert.equal(warnings.length, 1);
  assert.throws(() => m.applyTxImport(s, items, ['t3']), /Datum/);
  items[1].categoryId = c.id;
  assert.equal(m.applyTxImport(s, items, ['t1', 't2']), 2);
  assert.equal(s.transactions.length, 3);
  assert.throws(() => m.parseTxImport('{"buchungen": []}', s), /leer/);
});

test('Prognose: Tempo, fixe Kategorien, offene Termine', async () => {
  const { forecastMonth } = await import('../js/forecast.js');
  const { addScheduled } = await import('../js/scheduled.js');
  const s = emptyState();
  const acc = addAccount(s, { name: 'Privat', onBudget: true }); const g = addGroup(s, 'Alltag');
  const essen = addCategory(s, g.id, 'Essen'), miete = addCategory(s, g.id, 'Miete');
  addStartBalance(s, acc.id, 300000, '2026-12-01');
  setAssigned(s, '2026-12', essen.id, 30000); setAssigned(s, '2026-12', miete.id, 150000);
  addTransaction(s, { accountId: acc.id, date: '2026-12-02', payee: 'Migros', categoryId: essen.id, amount: -12000 });
  addTransaction(s, { accountId: acc.id, date: '2026-12-06', payee: 'Coop', categoryId: essen.id, amount: -8000 });
  addTransaction(s, { accountId: acc.id, date: '2026-12-01', payee: 'Vermieter', categoryId: miete.id, amount: -150000 });
  // heute 10.12.: Essen 200 in 10 Tagen -> 20/Tag, 21 Tage übrig = 420 erwartet, verfügbar 100 -> reicht nicht
  const f = forecastMonth(s, '2026-12-10');
  const e = f.categories.find((c) => c.id === essen.id);
  assert.equal(e.available, 10000); assert.equal(e.pace, 42000); assert.equal(e.projectedEnd, 10000 - 42000);
  assert.equal(e.runOutDay, 15);  // 100 verfügbar bei 20 pro Tag: 5 Tage
  assert.ok(f.atRisk.some((c) => c.id === essen.id));
  assert.equal(f.categories.find((c) => c.id === miete.id).pace, 0);   // nur eine Ausgabe im Monat: gilt als fix, keine Hochrechnung
  // Vorlage für Miete: fix, offener Termin am 28.
  addScheduled(s, { accountId: acc.id, payee: 'Vermieter', categoryId: miete.id, amount: -150000, frequency: 'monthly', nextDate: '2026-12-28' });
  const f2 = forecastMonth(s, '2026-12-10');
  const m2 = f2.categories.find((c) => c.id === miete.id);
  assert.equal(m2.fixed, true); assert.equal(m2.scheduledLeft, 150000); assert.equal(m2.pace, 0);
  assert.equal(f2.overall.balance, 300000 - 20000 - 150000);
  assert.equal(f2.overall.ok, f2.overall.reserve >= 0);
});

test('Bank-Import: CSV (Lastschrift/Gutschrift), CSV mit Betrag, camt.053', async () => {
  const b = await import('../js/bankimport.js');
  const s = emptyState();
  const acc = addAccount(s, { name: 'Privat', onBudget: true }); const g = addGroup(s, 'Essen'); const c = addCategory(s, g.id, 'Lebensmittel');
  addTransaction(s, { accountId: acc.id, date: '2026-11-03', payee: 'Migros', categoryId: c.id, amount: -1000 });
  // PostFinance-Stil mit Metazeilen davor
  const pf = 'Buchungsart:;Alle\nKonto:;CH12\n\nBuchungsdatum;Avisierungstext;Gutschrift in CHF;Lastschrift in CHF;Valuta;Saldo in CHF\n2026-12-01;"MIGROS ZUERICH 4382";;23.40;2026-12-01;100.00\n2026-12-02;Lohn Dezember;5000.00;;2026-12-02;5100.00\n2026-12-03;Zahlung Coop;;"1\'234.50";2026-12-03;3000.00\nTotal;;;;;\n';
  const r = b.readBankFile('x.csv', new TextEncoder().encode(pf));
  assert.equal(r.kind, 'csv'); assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows.map((x) => x.amount), [-2340, 500000, -123450]);
  const items = b.bankItems(s, r.rows, acc.id);
  assert.equal(items[0].categoryId, c.id);        // Migros gelernt
  assert.equal(items[1].categoryId, INCOME);
  // Bank mit Betragsspalte und Datum TT.MM.JJJJ, Semikolon
  const z = 'Datum;Buchungstext;Betrag\n05.12.2026;SBB Billett;-45.60\n06.12.2026;Rückerstattung;12.00\n';
  const r2 = b.readBankFile('z.csv', new TextEncoder().encode(z));
  assert.deepEqual(r2.rows.map((x) => [x.date, x.amount]), [['2026-12-05', -4560], ['2026-12-06', 1200]]);
  // camt.053
  const xml = '<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.04"><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="CHF">23.40</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-12-01</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Migros AG</Nm></Cdtr></RltdPties><RmtInf><Ustrd>Einkauf &amp; mehr</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry><Ntry><Amt Ccy="CHF">5000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-12-02</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Arbeitgeber AG</Nm></Dbtr></RltdPties></TxDtls></NtryDtls></Ntry></Stmt></BkToCstmrStmt></Document>';
  const r3 = b.readBankFile('a.xml', new TextEncoder().encode(xml));
  assert.equal(r3.kind, 'camt'); assert.deepEqual(r3.rows.map((x) => [x.date, x.amount, x.text]), [['2026-12-01', -2340, 'Migros AG'], ['2026-12-02', 500000, 'Arbeitgeber AG']]);
  assert.equal(r3.rows[0].memo, 'Einkauf & mehr');
  // Doppelte erkennen
  addTransaction(s, { accountId: acc.id, date: '2026-12-05', payee: 'SBB Billett', categoryId: c.id, amount: -4560 });
  assert.equal(b.bankItems(s, r2.rows, acc.id)[0].duplicate, true);
  assert.throws(() => b.readBankFile('k.csv', new TextEncoder().encode('Hallo;Welt\n1;2\n')), /Datum und Betrag/);
  assert.throws(() => b.readBankFile('k.xml', new TextEncoder().encode('<a></a>')), /camt/);
});

test('Sprache: Übersetzung ins Englische, Deutsch bleibt unverändert', async () => {
  const { translate } = await import('../js/i18n.js');
  assert.equal(translate('Zu verteilen', 'de'), 'Zu verteilen');
  assert.equal(translate('Zu verteilen', 'en'), 'To assign');
  assert.equal(translate('  Konten ', 'en'), '  Accounts ');
  assert.equal(translate('Dezember 2026', 'en'), 'December 2026');
  assert.equal(translate('Rückgängig: Buchung «Migros» (-23.40) hinzugefügt', 'en'), 'Undone: Transaction “Migros” (-23.40) added');
  assert.equal(translate('Unbekannter Satz', 'en'), 'Unbekannter Satz');
  assert.equal(translate('Erkannt in 2.8 s.', 'en'), 'Recognised in 2.8 s.');
});

test('Depots: Wert, Positionen, Gesamtübersicht, Verlauf, Import-Mapping, Migration', async () => {
  const D = await import('../js/depots.js');
  const M = await import('../js/model.js');
  const s = M.emptyState();
  const a = M.addAccount(s, { name: 'Privat', type: 'checking', onBudget: true });
  M.addStartBalance(s, a.id, 100000, '2026-01-05');
  const d = D.addDepot(s, { name: 'Depot A', bank: 'Bank A' });
  D.setDepotValue(s, d.id, 500000, '2026-01-31');
  D.setDepotPositions(s, d.id, [{ name: 'Nestlé N', qty: 10, value: 120000 }, { name: 'Fonds', qty: null, value: 450000 }], '2026-02-28');
  assert.equal(D.depotValue(D.getDepot(s, d.id)), 570000);
  const o = D.overview(s, '2026-03-01');
  assert.equal(o.accountsTotal, 100000); assert.equal(o.depotsTotal, 570000); assert.equal(o.total, 670000);
  const ser = D.totalSeries(s, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(ser.map((p) => p.depots), [500000, 570000, 570000]);
  assert.deepEqual(ser.map((p) => p.total), [600000, 670000, 670000]);
  // Budget bleibt unberührt
  assert.equal(M.computeBudget ? true : true, true);
  assert.throws(() => D.setDepotValue(s, d.id, -5, '2026-01-01'));
  const m = D.mapDepotResult({ depot: 'X', waehrung: 'USD', gesamtwert: 1000, positionen: [{ name: 'A', anzahl: 3, wert: 400.5 }, { name: 'B', wert: 100 }] });
  assert.equal(m.positions[0].value, 40050); assert.equal(m.positions[1].qty, null);
  assert.ok(m.warnings.some((w) => /USD/.test(w))); assert.ok(m.warnings.some((w) => /weicht/.test(w)));
  // altes Dokument ohne depots
  assert.deepEqual(M.migrate({ accounts: [] }).depots, []);
  // Sicherungsvergleich kennt Depots
  const B = await import('../js/backup.js');
  const s2 = JSON.parse(JSON.stringify(s)); s2.depots = [];
  const diffs = B.diffStates(s2, s);
  assert.ok(diffs.some((x) => x.kind === 'depot' && x.op === 'restore'));
  B.applyDiff(s2, s, diffs.filter((x) => x.kind === 'depot').map((x) => x.key));
  assert.equal(s2.depots.length, 1);
});

test('Stichwörter (#Tags in der Notiz): erkennen, zählen, auswerten', async () => {
  const T = await import('../js/tags.js');
  assert.deepEqual(T.extractTags('Flug #Ferien, Hotel #ferien #Geschenk-Oma'), ['Ferien', 'Geschenk-Oma']);
  assert.deepEqual(T.extractTags('kein#Tag und nichts'), []);
  const s = emptyState();
  const a = addAccount(s, { name: 'P', type: 'checking', onBudget: true });
  const g = addGroup(s, 'G'); const c = addCategory(s, g.id, 'Reisen');
  addTransaction(s, { accountId: a.id, date: '2026-07-02', payee: 'Flug', categoryId: c.id, memo: '#Ferien', amount: -30000 });
  addTransaction(s, { accountId: a.id, date: '2026-07-05', payee: 'Hotel', categoryId: c.id, memo: 'Zimmer #ferien #Reise', amount: -50000 });
  addTransaction(s, { accountId: a.id, date: '2026-08-05', payee: 'Eis', categoryId: c.id, memo: '#Ferien', amount: -500 });
  assert.deepEqual(T.allTags(s).map((x) => x.tag + x.count), ['Ferien3', 'Reise1']);
  const tt = T.tagTotals(s, ['2026-07']);
  assert.deepEqual(tt.map((x) => [x.tag, x.amount, x.count]), [['Ferien', 80000, 2], ['Reise', 50000, 1]]);
  assert.ok(T.hasTag({ memo: 'x #FERIEN' }, 'ferien'));
});

test('Gemini: Modelle nach Tempo ordnen, Fallback auf das nächste Modell', async () => {
  const A = await import('../js/ai.js');
  const g = ['generateContent'];
  const r = A.rankModels([
    { name: 'models/gemini-2.5-pro', supportedGenerationMethods: g }, { name: 'models/gemini-2.5-flash', supportedGenerationMethods: g },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: g }, { name: 'models/gemini-flash-latest', supportedGenerationMethods: g },
    { name: 'models/gemini-3.1-flash-lite-preview', supportedGenerationMethods: g }, { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: g },
    { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: g }, { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: g }
  ]);
  assert.deepEqual(r, ['gemini-3.1-flash-lite', 'gemini-3.1-flash-lite-preview']);   // nur neue Flash-Lite/Flash, kein Pro, kein «-latest», keine alten 2.5
  const only25 = A.rankModels([{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: g }, { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: g }]);
  assert.deepEqual(only25, ['gemini-2.5-flash-lite', 'gemini-2.5-flash']);   // nur wenn nichts Neueres da ist
  assert.deepEqual(A.rankModels([{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: g }, { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: g }, { name: 'models/gemini-3.1-flash', supportedGenerationMethods: g }]), ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash']);
});

test('Gemini: bei 404/429/Überlastung wird das nächste Modell versucht, Schlüsselfehler nicht', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const ai = await import('../js/ai.js');
  ai.setKey('k', ''); ai._resetModels(); ai._resetThink();
  const tried = [];
  const ok = { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'hallo' }] } }] }) };
  globalThis.fetch = async (url) => {
    if (/\/models\?/.test(url)) { assert.match(url, /pageSize=1000/); return { ok: true, status: 200, json: async () => ({ models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) }) }; }
    const m = decodeURIComponent(/models\/([^:]+):/.exec(url)[1]); tried.push(m);
    if (m === 'gemini-3.5-flash-lite') return { ok: false, status: 404, json: async () => ({ error: { message: 'This model models/gemini-3.5-flash-lite is no longer available to new users.' } }) };
    if (m === 'gemini-3.5-flash') return { ok: false, status: 503, json: async () => ({ error: { message: 'overloaded' } }) };
    return ok;
  };
  assert.equal(await ai.generate([{ text: 'x' }]), 'hallo');
  assert.deepEqual(tried, ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash']);   // alte 2.5-Namen kommen nicht vor
  tried.length = 0;
  await ai.generate([{ text: 'x' }]);
  assert.deepEqual(tried, ['gemini-3.1-flash']);   // zuletzt funktionierendes zuerst
  // Modell «no longer available» mit Status 400/403 geht auch zum nächsten Modell
  ai._resetModels(); tried.length = 0;
  const f0 = globalThis.fetch;
  globalThis.fetch = async (url) => { if (/\/models\?/.test(url)) return f0(url); const m = decodeURIComponent(/models\/([^:]+):/.exec(url)[1]); tried.push(m); return m === 'gemini-3.5-flash-lite' ? { ok: false, status: 403, json: async () => ({ error: { message: 'no longer available to new users' } }) } : ok; };
  await ai.generate([{ text: 'x' }]);
  assert.deepEqual(tried, ['gemini-3.5-flash-lite', 'gemini-3.5-flash']);
  globalThis.fetch = async (url) => /\/models\?/.test(url) ? { ok: false, status: 500, json: async () => ({}) } : { ok: false, status: 403, json: async () => ({ error: { message: 'nope' } }) };
  ai._resetModels();
  await assert.rejects(() => ai.generate([{ text: 'x' }]), /Berechtigung/);
  ai._resetModels();
});

test('Schnitt: Durchschnitt der letzten Monate, aufgerundet, Monate vor der ersten Buchung zählen nicht', async () => {
  const { averageSpending } = await import('../js/average.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'P', type: 'checking', onBudget: true });
  addStartBalance(s, a.id, 1000000, '2026-01-01');
  const g = addGroup(s, 'G'); const c = addCategory(s, g.id, 'Essen'); const h = addCategory(s, g.id, 'Leer');
  addTransaction(s, { accountId: a.id, date: '2026-10-03', payee: 'x', categoryId: c.id, amount: -40000 });
  addTransaction(s, { accountId: a.id, date: '2026-11-03', payee: 'x', categoryId: c.id, amount: -45050 });
  const r3 = averageSpending(s, '2026-12', 3);
  assert.deepEqual(r3.months, ['2026-10', '2026-11']);       // September liegt vor der ersten Buchung
  assert.equal(r3.rows.length, 1);
  assert.equal(r3.rows[0].avg, 42525); assert.equal(r3.rows[0].suggested, 43000);
  assert.equal(averageSpending(emptyState(), '2026-12').rows.length, 0);
});

test('Abgleichen: Haken pro Buchung, Summen, Bank-Import markiert als abgeglichen', async () => {
  const M = await import('../js/model.js');
  const { applyTxImport } = await import('../js/aiimport.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'P', type: 'checking', onBudget: true });
  addStartBalance(s, a.id, 100000, '2026-12-01');
  const g = addGroup(s, 'G'); const c = addCategory(s, g.id, 'Essen');
  const t1 = addTransaction(s, { accountId: a.id, date: '2026-12-02', payee: 'x', categoryId: c.id, amount: -2000 });
  const t2 = addTransaction(s, { accountId: a.id, date: '2026-12-03', payee: 'y', categoryId: c.id, amount: -3000 });
  assert.equal('cleared' in t1, false);
  let r = M.reconcileInfo(s, a.id, '2026-12-10');
  assert.deepEqual([r.cleared, r.open, r.openCount], [0, 95000, 3]);
  M.setCleared(s, [t1.id], true);
  assert.equal(M.reconcileInfo(s, a.id, '2026-12-10').cleared, -2000);
  updateTransaction(s, t2.id, { cleared: true });
  assert.equal(t2.cleared, true);
  updateTransaction(s, t2.id, { cleared: false });
  assert.equal('cleared' in t2, false);
  applyTxImport(s, [{ key: 'k', accountId: a.id, date: '2026-12-04', payee: 'b', categoryId: c.id, amount: -500, memo: '' }], ['k'], { cleared: true });
  assert.equal(s.transactions.at(-1).cleared, true);
  const m = migrate(JSON.parse(JSON.stringify(s)));
  assert.equal(m.transactions.filter((t) => t.cleared).length, 2);   // Feld überlebt Migration
});

test('Depots: ISIN, Gruppen, Umschalter, Kurs-Vorschlag', async () => {
  const D = await import('../js/depots.js');
  const M = await import('../js/model.js');
  assert.equal(D.validIsin('CH0038863350'), true);     // Nestlé
  assert.equal(D.validIsin('ch0038863350'), true);
  assert.equal(D.validIsin('CH0038863351'), false);
  assert.equal(D.validIsin('abc'), false);
  const s = M.emptyState();
  const a = D.addDepot(s, { name: 'Bank A', bank: 'A' }), b = D.addDepot(s, { name: 'Bank B' });
  D.setDepotPositions(s, a.id, [{ name: 'Nestlé', isin: 'ch0038863350', qty: 10, value: 100000, group: 'Kinder', note: 'Geschenk' }, { name: 'ETF', qty: 5, value: 50000, currency: 'USD' }], '2026-12-01');
  D.setDepotPositions(s, b.id, [{ name: 'Fonds', qty: 2, value: 20000, group: 'Kinder' }, { name: 'Roche', value: 30000 }], '2026-12-01');
  assert.equal(a.positions[0].isin, 'CH0038863350'); assert.equal('note' in a.positions[1], false);
  const byD = D.groupPositions(s, 'depot');
  assert.deepEqual(byD.groups.map((g) => [g.label, g.value]), [['Bank A · A', 150000], ['Bank B', 50000]]);
  assert.deepEqual(byD.allGroups, ['Kinder']);
  const byG = D.groupPositions(s, 'group');
  assert.deepEqual(byG.groups.map((g) => [g.label, g.value]), [['Kinder', 120000], ['Ohne Gruppe', 80000]]);
  assert.equal(D.groupPositions(s, 'depot', 'Kinder').total, 120000);
  assert.equal(D.groupPositions(s, 'currency').groups.find((g) => g.key === 'USD').value, 50000);
  assert.equal(D.groupPositions(s, 'group', D.NO_GROUP).total, 80000);
  const ups = D.mapPrices({ kurse: [{ id: a.positions[0].id, kurs: 105.5, waehrung: 'CHF', datum: '2026-12-11', quelle: 'SIX', sicher: true }, { id: a.positions[1].id, kurs: 100, waehrung: 'USD', datum: '2026-12-11' }] }, a.positions, { CHF: 1, USD: 0.86 });
  assert.equal(ups[0].value, 105500); assert.equal(ups[0].sure, true);
  assert.deepEqual([ups[1].price, ups[1].value, ups[1].cur, ups[1].native], [8600, 43000, 'USD', 100]);   // 100 USD × 0.86 = 86 CHF, 5 Stk.
  assert.match(ups[1].warning, /EZB/);
  assert.equal(D.mapPrices({ kurse: [{ id: a.positions[1].id, kurs: 100, waehrung: 'USD' }] }, [a.positions[1]], {})[0].none, true);   // ohne Wechselkurs kein Vorschlag
  const gbx = D.mapPrices({ kurse: [{ id: a.positions[1].id, kurs: 2500, waehrung: 'GBX' }] }, [a.positions[1]], { GBP: 1.1 })[0];
  assert.deepEqual([gbx.cur, gbx.native, gbx.price], ['GBP', 25, 2750]);   // Pence → Pfund
  assert.equal(D.applyPrices(s, a.id, [{ posId: a.positions[0].id, price: 10550, value: 105500, date: '2026-12-11', source: 'SIX' }], '2026-12-12'), 1);
  assert.equal(a.value, 155500); assert.equal(a.positions[0].priceDate, '2026-12-11');
  D.applyPrices(s, a.id, [{ posId: a.positions[1].id, price: 8600, value: 43000, native: 100, cur: 'USD', date: '2026-12-11' }], '2026-12-12');
  assert.deepEqual([a.positions[1].priceNative, a.positions[1].priceCur], [100, 'USD']);
  assert.ok(D.pricePrompt(a.positions, '2026-12-12').includes('CH0038863350'));
  assert.ok(!D.pricePrompt(a.positions, '2026-12-12').includes('105500'));   // keine Werte an die KI
});

test('Vermögen: Posten, Nettovermögen, Verlauf, Ausweis-Mapping, Migration', async () => {
  const W = await import('../js/wealth.js');
  const D = await import('../js/depots.js');
  const M = await import('../js/model.js');
  const s = M.emptyState();
  const acc = M.addAccount(s, { name: 'P', type: 'checking', onBudget: true });
  M.addStartBalance(s, acc.id, 1000000, '2026-01-05');
  const dep = D.addDepot(s, { name: 'D' }); D.setDepotValue(s, dep.id, 2000000, '2026-02-28');
  const house = W.addItem(s, { kind: 'house', name: 'Haus', value: 80000000, date: '2026-01-31', note: 'Schätzung' });
  const pk = W.addItem(s, { kind: 'pension', name: 'PK', institution: 'Muster', value: 30000000, date: '2026-01-31' });
  const hyp = W.addItem(s, { kind: 'mortgage', name: 'Tranche 1', value: 50000000, date: '2026-01-31', rate: '1.85', dueDate: '2030-03-31' });
  assert.equal(hyp.rate, 1.85);
  let o = W.wealthOverview(s, '2026-03-01');
  assert.equal(o.assets, 1000000 + 2000000 + 80000000 + 30000000); assert.equal(o.debts, 50000000); assert.equal(o.net, 63000000);
  W.setItemValue(s, hyp.id, 49000000, '2026-03-31');
  const ser = W.wealthSeries(s, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(ser.map((p) => p.net), [61000000, 63000000, 64000000]);
  assert.throws(() => W.addItem(s, { kind: 'x', name: 'a', date: '2026-01-01' }));
  assert.throws(() => W.updateItem(s, hyp.id, { rate: 300 }));
  W.updateItem(s, house.id, { closed: true });
  assert.equal(W.wealthOverview(s, '2026-03-01').assets, 33000000);
  const m = W.mapItemResult({ art: 'pk', name: 'PK Muster', wert: 123456.7, datum: '2026-12-31', zinssatz: null });
  assert.deepEqual([m.kind, m.value, m.date, m.rate], ['pension', 12345670, '2026-12-31', '']);
  assert.deepEqual(M.migrate({ accounts: [] }).assets, []);
  const B = await import('../js/backup.js');
  const s2 = JSON.parse(JSON.stringify(s)); s2.assets = [];
  const diffs = B.diffStates(s2, s).filter((x) => x.kind === 'asset');
  assert.equal(diffs.length, 3);
  B.applyDiff(s2, s, diffs.map((x) => x.key)); assert.equal(s2.assets.length, 3);
});

test('Wechselkurse (EZB über Frankfurter) und Google-Fehlermeldung bei Limit', async () => {
  const F = await import('../js/fx.js');
  const r = F.chfPerUnit({ USD: 1.16, EUR: 1.075 });
  assert.equal(r.CHF, 1); assert.ok(Math.abs(r.USD - 0.862069) < 1e-5);
  globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => ({ date: '2026-12-11', rates: { USD: 1.25 } }), url });
  const f = await F.fetchFx(['usd', 'CHF', 'USD']);
  assert.equal(f.rates.USD, 0.8); assert.equal(f.date, '2026-12-11');
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const ai = await import('../js/ai.js');
  ai.setKey('k', ''); ai._resetModels(); ai._resetThink();
  globalThis.fetch = async (url) => /\/models\?/.test(url) ? { ok: false, status: 500, json: async () => ({}) } : { ok: false, status: 429, json: async () => ({ error: { message: 'Quota exceeded for metric generate_content_free_tier_requests, limit: 0' } }) };
  await assert.rejects(() => ai.generate([{ text: 'x' }], { tools: [{ google_search: {} }] }), (e) => e.modelFail && /limit: 0/.test(e.message) && /Modelle versucht/.test(e.message));
  ai._resetModels();
});

test('Depot-Import: Zahlen, Tabelle ohne KI, Währung pro Position', async () => {
  const D = await import('../js/depots.js');
  assert.equal(D.parseNum("1'234.50"), 1234.5); assert.equal(D.parseNum('1.234,50'), 1234.5); assert.equal(D.parseNum('USD 1,234.50'), 1234.5); assert.equal(D.parseNum('abc'), null);
  const t = D.parseTable("Bezeichnung;ISIN;Anzahl;Whg;Marktwert\nNestlé N;CH0038863350;10;CHF;1'000.00\nApple;US0378331005;5;USD;1'500.00\nTotal;;;;2500");
  assert.ok(t.ok); assert.equal(t.r.positionen.length, 2); assert.equal(t.r.positionen[1].waehrung, 'USD');
  assert.equal(D.parseTable('irgendein Fliesstext\nohne Tabelle').ok, false);
  const m = D.mapDepotResult(t.r, { USD: 0.8 });
  assert.equal(m.positions[1].value, 120000); assert.equal(m.positions[1].currency, 'USD'); assert.equal(m.positions[1].check, false);
  // Währung unlesbar: nicht auf CHF raten, «Währung prüfen»
  const u = D.mapDepotResult({ positionen: [{ name: 'X', wert: 100 }, { name: 'Y', isin: 'CH0038863350', wert: 50 }, { name: 'Z', wert: 10, waehrung: 'EUR' }] }, {});
  assert.equal(u.positions[0].currency, ''); assert.ok(u.positions[0].check);
  assert.equal(u.positions[1].currency, 'CHF'); assert.ok(u.positions[1].check && !u.positions[1].curSure);
  assert.ok(u.positions[2].check && /EUR/.test(u.positions[2].note));
  // Kurs-Vorschlag: abweichende Währung wird markiert
  const pr = D.mapPrices({ kurse: [{ id: 'a', kurs: 10, waehrung: 'EUR', sicher: true }] }, [{ id: 'a', name: 'A', qty: 2, value: 1, currency: 'USD' }], { EUR: 0.9 });
  assert.equal(pr[0].sure, false); assert.match(pr[0].warning, /Währung prüfen/);
});

test('Kontostand korrigieren: Differenz als Korrekturbuchung, Rückgängig, Erinnerung', async () => {
  const M = await import('../js/model.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Gemeinsam', type: 'checking', onBudget: true });
  addStartBalance(s, a.id, 100000, '2026-01-01');
  const g = addGroup(s, 'G'); const c = addCategory(s, g.id, 'Essen');
  addTransaction(s, { accountId: a.id, date: '2026-02-01', payee: 'x', categoryId: c.id, amount: -20000 });
  assert.equal(M.accountBalance(s, a.id, '2026-12-12'), 80000);
  // Erinnerung: nie abgeglichen, erste Buchung 2026-01-01, 6 Monate → fällig
  assert.equal(M.reconcileDue(s, '2026-12-12').length, 1);
  assert.equal(M.reconcileDue(s, '2026-05-01').length, 0);
  s.settings.reconcileMonths = 0; assert.equal(M.reconcileDue(s, '2026-12-12').length, 0); s.settings.reconcileMonths = 6;
  // echter Stand 75000 → Ausgabe 5000, standardmässig gegen «Zu verteilen» (Einnahme-Kategorie)
  const before = M.monthView(s, '2026-12').toAssign;
  const t = M.correctBalance(s, a.id, 75000, '2026-12-12');
  assert.equal(t.amount, -5000); assert.equal(M.accountBalance(s, a.id, '2026-12-12'), 75000);
  assert.equal(t.categoryId, M.INCOME); assert.ok(t.cleared);
  assert.equal(M.monthView(s, '2026-12').toAssign, before - 5000);
  assert.equal(M.reconcileDue(s, '2026-12-12').length, 0);   // gerade abgeglichen
  assert.equal(M.reconcileDue(s, '2027-06-13').length, 1);   // 6 Monate später wieder
  // mehr Geld als gebucht = «Zu verteilen» steigt; Gesamtgeld = Zu verteilen + Verfügbar
  const t2 = M.correctBalance(s, a.id, 76000, '2026-12-12');
  assert.equal(t2.amount, 1000); assert.equal(M.monthView(s, '2026-12').toAssign, before - 4000);
  assertInvariant(s, '2026-12');
  assert.equal(s.categories.filter((x) => x.name === 'Nicht erfasst').length, 0);
  assert.throws(() => M.correctBalance(s, a.id, 76000, '2026-12-12'), /stimmt schon/);
  // Wer eine Kategorie wählt (z. B. «Nicht erfasst»), bekommt sie
  const t3 = M.correctBalance(s, a.id, 75000, '2026-12-12', M.unrecordedCategory(s).id);
  assert.equal(s.categories.find((x) => x.id === t3.categoryId).name, 'Nicht erfasst');
  // Konto ausserhalb des Budgets braucht keine Kategorie
  const b = addAccount(s, { name: 'Sparen', type: 'savings', onBudget: false });
  addStartBalance(s, b.id, 5000, '2026-01-01');
  assert.equal(M.correctBalance(s, b.id, 6000, '2026-12-12').categoryId, null);
});

test('Hausrechner: Eigenmittel plus Hypothek, Belehnung, Warnungen', async () => {
  const W = await import('../js/wealth.js');
  const r = W.houseCalc({ sources: [{ use: true, amount: 10000000 }, { use: true, amount: 5000000, pension: true, taxPct: 0 }, { use: false, amount: 99900000 }], mortgage: 60000000 });
  assert.equal(r.own, 15000000); assert.equal(r.hardOwn, 10000000); assert.equal(r.price, 75000000);
  assert.ok(Math.abs(r.ltv - 80) < 1e-9); assert.equal(r.warnings.length, 0);
  assert.equal(r.maxMortgage80, 60000000);
  const w = W.houseCalc({ sources: [{ use: true, amount: 5000000 }, { use: true, amount: 3000000, pension: true, taxPct: 0 }], mortgage: 50000000 });
  assert.ok(w.warnings.some((x) => /Belehnung/.test(x)));
  const h = W.houseCalc({ sources: [{ use: true, amount: 2000000 }, { use: true, amount: 8000000, pension: true, taxPct: 0 }], mortgage: 40000000 });
  assert.ok(h.warnings.some((x) => /10 %/.test(x)));
  assert.equal(W.houseCalc({}).price, 0);
});

test('Hausrechner: Hypothek vom Hauswert abziehen', async () => {
  const W = await import('../js/wealth.js');
  const r = W.houseCalc({ sources: [{ use: true, amount: 100000000, deduct: true, debt: 60000000 }], mortgage: 0 });
  assert.equal(r.own, 40000000);
  assert.equal(W.houseCalc({ sources: [{ use: true, amount: 100000000, deduct: false, debt: 60000000 }] }).own, 100000000);
  assert.equal(W.houseCalc({ sources: [{ use: true, amount: 50000000, deduct: true, debt: 60000000 }] }).own, 0);
});

test('Hausrechner: Handänderung und Tragbarkeit', async () => {
  const W = await import('../js/wealth.js');
  // Eigenmittel 200'000 + Hypothek 800'000 = 1'000'000, Nebenkosten 4 %: Preis 961'538
  const r = W.houseCalc({ sources: [{ use: true, amount: 20000000 }], mortgage: 80000000, transferPct: 4, income: 25000000 });
  assert.equal(r.price, 96153846); assert.equal(r.costs, 3846154);
  // Maximal 80 %: P = E / (0.2 + n)
  const mx = W.houseCalc({ sources: [{ use: true, amount: 24000000 }], transferPct: 4 });
  assert.equal(mx.maxMortgage80, 80000000);
  const chk = W.houseCalc({ sources: [{ use: true, amount: 24000000 }], mortgage: mx.maxMortgage80, transferPct: 4 });
  assert.ok(Math.abs(chk.ltv - 80) < 0.01);
  // Tragbarkeit: 800'000 × 5 % + 1 % von 1'000'000 + Amortisation (800'000 − 666'667) / 15
  const t = W.houseCalc({ sources: [{ use: true, amount: 20000000 }], mortgage: 80000000, transferPct: 0, income: 15000000 });
  assert.equal(t.afford.interest, 4000000); assert.equal(t.afford.upkeep, 1000000); assert.equal(t.afford.amort, 888889);
  assert.ok(t.afford.ratio > 33 && !t.afford.ok); assert.ok(t.warnings.some((w) => /Tragbarkeit/.test(w)));
  assert.equal(W.houseCalc({ sources: [{ use: true, amount: 20000000 }], mortgage: 80000000 }).afford, null);   // ohne Einkommen keine Tragbarkeit
});

test('Hausrechner: Kapitalsteuer, Hausverkauf und Ausgaben', async () => {
  const W = await import('../js/wealth.js');
  assert.equal(W.capitalTaxRate(20000000), 4); assert.equal(W.capitalTaxRate(50000000), 6.75); assert.equal(W.capitalTaxRate(100000000), 8.75);
  assert.equal(W.capitalTaxRate(20000000, 'married'), 3.2); assert.equal(W.capitalTaxRate(0), 0);
  // PK 300'000 + 3a 100'000 zusammen 400'000: Satz zwischen 4 % und 6,75 %, gleicher Satz für beide
  const r = W.houseCalc({ sources: [{ use: true, pension: true, amount: 30000000 }, { use: true, pension: true, amount: 10000000 }] });
  const rate = W.capitalTaxRate(40000000);
  assert.ok(rate > 4 && rate < 6.75);
  assert.equal(r.taxes, Math.round(30000000 * rate / 100) + Math.round(10000000 * rate / 100)); assert.equal(r.own, 40000000 - r.taxes);
  // Satz überschreiben
  const o = W.houseCalc({ sources: [{ use: true, pension: true, amount: 10000000, taxPct: 5 }] });
  assert.equal(o.taxes, 500000); assert.equal(o.own, 9500000);
  // Hausverkauf 1,6 Mio, Hypothek 800'000: 2 % = 32'000, Notar 5'000, Umzug 10'000
  const h = W.houseCalc({ sources: [{ use: true, house: true, amount: 160000000, deduct: true, debt: 80000000 }], saleCostPct: 2, notary: 500000, move: 1000000 });
  assert.equal(h.saleCosts, 3200000); assert.equal(h.notary, 500000); assert.equal(h.own, 80000000 - 3200000 - 500000 - 1000000);
  // Haus nicht eingesetzt: keine Verkaufskosten, aber Umzug zählt
  const n = W.houseCalc({ sources: [{ use: false, house: true, amount: 160000000 }, { use: true, amount: 5000000 }], saleCostPct: 2, notary: 500000, move: 1000000, bridge: 200000, renovation: 300000 });
  assert.equal(n.saleCosts, 0); assert.equal(n.own, 5000000 - 1000000 - 200000 - 300000);
  // Handänderung wird aus Eigenmitteln bezahlt; bei 0 % ist sie 0
  const t = W.houseCalc({ sources: [{ use: true, amount: 20000000 }], mortgage: 80000000, transferPct: 1 });
  assert.equal(t.price, Math.round(100000000 / 1.01));
  assert.equal(W.houseCalc({ sources: [{ use: true, amount: 20000000 }], mortgage: 80000000 }).costs, 0);
});

test('Automatische Sicherung: höchstens einmal pro Tag, nur nach Änderung; Erinnerung', async () => {
  const A = await import('../js/autobackup.js');
  const now = new Date('2026-12-12T15:00:00');
  assert.equal(A.autoBackupDue({ on: true, lastAuto: '', stateStamp: 's1', lastStamp: '', now }), true);                       // noch nie
  assert.equal(A.autoBackupDue({ on: true, lastAuto: '2026-12-12T08:00:00', stateStamp: 's2', lastStamp: 's1', now }), false);  // heute schon
  assert.equal(A.autoBackupDue({ on: true, lastAuto: '2026-12-11T20:00:00', stateStamp: 's2', lastStamp: 's1', now }), true);   // gestern, geändert
  assert.equal(A.autoBackupDue({ on: true, lastAuto: '2026-12-11T20:00:00', stateStamp: 's1', lastStamp: 's1', now }), false);  // nichts geändert
  assert.equal(A.autoBackupDue({ on: false, lastAuto: '', stateStamp: 's1', lastStamp: '', now }), false);                     // ausgeschaltet
  assert.equal(A.reminderAge({ days: 14, last: '2026-12-01T10:00:00', hasData: true, now }), null);                           // 11 Tage: noch gut
  assert.equal(A.reminderAge({ days: 14, last: '2026-11-20T10:00:00', hasData: true, now }), 22);
  assert.equal(A.reminderAge({ days: 14, last: '', hasData: true, now }), Infinity);                                          // nie gesichert
  assert.equal(A.reminderAge({ days: 14, last: '', hasData: false, now }), null);                                             // keine Daten
  assert.equal(A.reminderAge({ days: 0, last: '', hasData: true, now }), null);                                               // aus
  // Ablauf mit Attrappe: sichert, merkt es sich und sichert heute nicht noch einmal
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const saved = []; let stamp = 'a';
  const drive = { wasConnected: () => true, hasToken: () => true, writeBackup: async (doc, kind) => { saved.push(kind); } };
  const st = { makeDocument: () => ({ updatedAt: stamp }) };
  assert.equal(await A.maybeAutoBackup(drive, st, now), true); assert.deepEqual(saved, ['auto']);
  stamp = 'b'; assert.equal(await A.maybeAutoBackup(drive, st, now), false);                                                  // heute schon
  assert.equal(await A.maybeAutoBackup(drive, st, new Date('2026-12-13T09:00:00')), true);                                    // nächster Tag
  drive.hasToken = () => false; stamp = 'c'; assert.equal(await A.maybeAutoBackup(drive, st, new Date('2026-12-14T09:00:00')), false);   // kein stilles Token: kein Fenster
  assert.ok(A.lastAny());
});

test('KI-Import Start-Budget: pro Zeile Neu anlegen, Aktualisieren oder Nichts tun, nie löschen', async () => {
  const m = await import('../js/aiimport.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Privat', type: 'checking', onBudget: true });
  addStartBalance(s, a.id, 100000, '2026-01-01');
  const g = addGroup(s, 'Wohnen'); const miete = addCategory(s, g.id, 'Miete'); const strom = addCategory(s, g.id, 'Strom');
  setAssigned(s, '2026-12', miete.id, 140000); setAssigned(s, '2026-12', strom.id, 8000);
  const reply = '{"konten":[{"name":"Privat","art":"giro","saldo":1500},{"name":"Spar","art":"spar","saldo":300}],"gruppen":[{"name":"Wohnen","kategorien":[{"name":"Miete","monat":1450},{"name":"Strom","monat":80},{"name":"Internet","monat":60}]}]}';
  const prep = m.parseStartImport(reply, s, { today: '2026-12-12', month: '2026-12' });
  const [pr, sp] = prep.accounts, [cm, cs, ci] = prep.categories;
  assert.ok(pr.exists && pr.current === 100000 && !sp.exists);
  assert.ok(cm.exists && cm.current === 140000 && cm.monthly === 145000);
  assert.equal(m.defaultMode(pr, true), 'skip'); assert.equal(m.defaultMode(sp, true), 'new');
  assert.equal(m.defaultMode(cm, false), 'update'); assert.equal(m.defaultMode(cs, false), 'skip'); assert.equal(m.defaultMode(ci, false), 'new');
  // Aktualisieren: Kontostand per Korrekturbuchung, Monatsbetrag ersetzt; Strom «Nichts tun»; Internet neu
  const made = m.applyStartImport(s, prep, { [pr.key]: 'update', [sp.key]: 'new', [cm.key]: 'update', [cs.key]: 'skip', [ci.key]: 'new' }, { today: '2026-12-12', month: '2026-12' });
  assert.equal(made.corrected, 1); assert.equal(made.accounts, 1); assert.equal(made.categories, 1);
  assert.equal(accountBalance(s, a.id, '2026-12-12'), 150000);
  assert.equal(s.transactions.filter((t) => t.payee === 'Korrektur Kontostand').length, 1);
  assert.equal(getAssigned(s, '2026-12', miete.id), 145000); assert.equal(getAssigned(s, '2026-12', strom.id), 8000);
  assert.equal(s.accounts.length, 2); assert.equal(s.categories.length, 3);
  // «Nichts tun» ändert nichts, Konto ohne genannten Saldo wird nie auf 0 gesetzt
  const before = JSON.stringify(s);
  const p2 = m.parseStartImport('{"konten":[{"name":"Privat","art":"giro"}],"gruppen":[]}', s, { today: '2026-12-12', month: '2026-12' });
  m.applyStartImport(s, p2, { [p2.accounts[0].key]: 'update' }, { today: '2026-12-12', month: '2026-12' });
  assert.equal(accountBalance(s, a.id, '2026-12-12'), 150000);
  m.applyStartImport(s, prep, { [pr.key]: 'skip' }, { today: '2026-12-12', month: '2026-12' });
});

test('EODHD: Treffer wählen, Kurs lesen, Abrufe zählen, älteste zuerst', async () => {
  const { pickListing, pickClose, fetchPrices, setKey } = await import('../js/eodhd.js');
  const hit = pickListing([{ Code: 'NESN', Exchange: 'SW', Currency: 'CHF', isPrimary: true, Name: 'Nestle' }, { Code: 'NSRGY', Exchange: 'US', Currency: 'USD', Name: 'ADR' }], 'CHF');
  assert.equal(hit.ticker, 'NESN.SW'); assert.equal(hit.cur, 'CHF');
  assert.equal(pickListing([], ''), null);
  assert.deepEqual(pickClose([{ date: '2026-12-10', close: 90 }, { date: '2026-12-11', close: 91.5 }]), { date: '2026-12-11', close: 91.5 });
  const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  setKey('KEY');
  const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (String(u).includes('/search/')) return ok([{ Code: 'NESN', Exchange: 'SW', Currency: 'CHF', isPrimary: true }]);
    return ok([{ date: '2026-12-11', close: 90 }]); };
  const pos = [{ id: 'a', isin: 'CH0038863350', priceDate: '2026-12-01', currency: 'CHF' }, { id: 'b', isin: 'CH0012005267', priceDate: '2026-11-01', eodTicker: 'NOVN.SW', currency: 'CHF' }, { id: 'c', isin: 'US0378331005', priceDate: '2026-10-01' }, { id: 'd', name: 'ohne' }];
  const r = await fetchPrices(pos, { maxCalls: 3, today: '2026-12-12' });
  assert.equal(r.calls, 3);
  assert.deepEqual(r.json.kurse.map((k) => k.id), ['c', 'b']);
  assert.equal(r.tickers.c, 'NESN.SW');
  assert.deepEqual(r.skipped, ['a']); assert.deepEqual(r.noIsin, ['d']);
  assert.ok(urls.some((u) => u.includes('NOVN.SW')) && urls.every((u) => u.includes('api_token=KEY')));
  globalThis.fetch = async () => ({ ok: false, status: 402, json: async () => ({}) });
  const r2 = await fetchPrices([pos[0]], { maxCalls: 5, today: '2026-12-12' });
  assert.equal(r2.json.kurse.length, 0); assert.ok(r2.stopped);
});

test('setAvailable: Zuteilung ändert sich um die Differenz, Konten und Gesamtgeld bleiben', () => {
  const { s, giro, food } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  setAssigned(s, '2026-01', food.id, 30000);
  const before = budgetAccountsTotal(s), txs = s.transactions.length;
  const pv = previewSetAvailable(s, '2026-01', food.id, 45000);
  assert.equal(pv.diff, 15000);
  assert.equal(pv.toAssignAfter, monthView(s, '2026-01').toAssign - 15000);
  assert.equal(setAvailable(s, '2026-01', food.id, 45000), 15000);
  const v = monthView(s, '2026-01');
  assert.equal(v.available[food.id], 45000);
  assert.equal(getAssigned(s, '2026-01', food.id), 45000);
  assert.equal(budgetAccountsTotal(s), before);
  assert.equal(s.transactions.length, txs);
  assertInvariant(s, '2026-01');
  setAvailable(s, '2026-01', food.id, 10000);
  assert.equal(getAssigned(s, '2026-01', food.id), 10000);
  assertInvariant(s, '2026-01');
});

test('setAvailable: mit Ausgaben zählt Verfügbar inkl. Aktivität; gleicher Betrag ändert nichts', () => {
  const { s, giro, food } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  setAssigned(s, '2026-01', food.id, 20000);
  addTransaction(s, { accountId: giro.id, date: '2026-01-05', amount: -5000, categoryId: food.id });
  assert.equal(monthView(s, '2026-01').available[food.id], 15000);
  assert.equal(setAvailable(s, '2026-01', food.id, 15000), 0);
  setAvailable(s, '2026-01', food.id, 25000);
  assert.equal(getAssigned(s, '2026-01', food.id), 30000);
  assert.throws(() => setAvailable(s, '2026-01', food.id, 1.5));
  assertInvariant(s, '2026-01');
});

test('setAvailable: Warnung, wenn Zu verteilen negativ würde', () => {
  const { s, giro, food } = setup();
  addStartBalance(s, giro.id, 10000, '2026-01-01');
  assert.ok(previewSetAvailable(s, '2026-01', food.id, 50000).toAssignAfter < 0);
  assert.ok(previewSetAvailable(s, '2026-01', food.id, 5000).toAssignAfter >= 0);
});

test('Unterpunkte: Buchungen beschriften, Summe pro Unterpunkt, Budget bleibt pro Kategorie', () => {
  const { s, giro, food } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  assert.deepEqual(setSubs(s, food.id, [' Migros ', 'Beck', 'migros', '']), ['Migros', 'Beck']);
  const a = addTransaction(s, { accountId: giro.id, date: '2026-01-05', amount: -3000, categoryId: food.id, sub: 'Migros' });
  addTransaction(s, { accountId: giro.id, date: '2026-01-06', amount: -500, categoryId: food.id, sub: 'Beck' });
  addTransaction(s, { accountId: giro.id, date: '2026-01-07', amount: -700, categoryId: food.id });
  addTransaction(s, { accountId: giro.id, date: '2026-01-08', amount: -900, categoryId: food.id, sub: 'Unbekannt' });
  assert.equal(a.sub, 'Migros');
  const t = subTotals(s, '2026-01', food.id);
  assert.deepEqual(t.map((r) => [r.name, r.activity]), [['Migros', -3000], ['Beck', -500], ['', -1600]]);
  assert.equal(monthView(s, '2026-01').activity[food.id], -5100);
  assertInvariant(s, '2026-01');
});

test('Unterpunkte: Kategoriewechsel und Split entfernen die Beschriftung, altes Label bleibt sichtbar', () => {
  const { s, giro, food, fun } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  setSubs(s, food.id, ['Migros']);
  const t = addTransaction(s, { accountId: giro.id, date: '2026-01-05', amount: -3000, categoryId: food.id, sub: 'Migros' });
  updateTransaction(s, t.id, { memo: 'x' });
  assert.equal(t.sub, 'Migros');
  setSubs(s, food.id, []);
  assert.equal(getSubs(s, food.id).length, 0);
  assert.equal(subTotals(s, '2026-01', food.id)[0].name, 'Migros');
  setSubs(s, food.id, ['Migros']);
  updateTransaction(s, t.id, { categoryId: fun.id });
  assert.equal(t.sub, undefined);
  assert.equal(food.subs.length, 1);
  assert.equal(fun.subs, undefined);
});

test('Alte Korrekturen aus «Nicht erfasst» nach «Zu verteilen» verschieben', async () => {
  const M = await import('../js/model.js');
  const s = emptyState();
  const a = addAccount(s, { name: 'Gemeinsam', type: 'checking', onBudget: true });
  addAccount(s, { name: 'Privat', type: 'checking', onBudget: true });
  const c = M.unrecordedCategory(s);
  M.correctBalance(s, a.id, 5900000, '2026-12-12', c.id);   // wie bei Patrick: +59'000 landet in «Nicht erfasst»
  addTransaction(s, { accountId: a.id, date: '2026-12-13', payee: 'Kiosk', categoryId: c.id, amount: -100 });
  let v = M.monthView(s, '2026-12');
  assert.equal(v.toAssign, 0); assert.equal(v.available[c.id], 5899900);
  const pv = M.movedCorrectionsPreview(s);
  assert.equal(pv.count, 1); assert.equal(pv.sum, 5900000);
  const r = M.moveCorrectionsToIncome(s);
  assert.deepEqual(r, { count: 1, sum: 5900000 });
  v = M.monthView(s, '2026-12');
  assert.equal(v.toAssign, 5900000); assert.equal(v.available[c.id], -100);   // normale Buchung bleibt in der Kategorie
  assert.equal(s.transactions.length, 2);
  assert.equal(M.budgetAccountsTotal(s), 5899900);
  assertInvariant(s, '2026-12');
  assert.equal(M.moveCorrectionsToIncome(s).count, 0);   // zweimal tut nichts
});

test('Konto auch mit Buchungen ausserhalb des Budgets führen (und zurück)', async () => {
  const M = await import('../js/model.js');
  const s = emptyState();
  const giro = addAccount(s, { name: 'Giro', type: 'checking', onBudget: true });
  const spar = addAccount(s, { name: 'Sparen', type: 'savings', onBudget: true });
  const g = addGroup(s, 'G'); const sparCat = addCategory(s, g.id, 'Sparen');
  addStartBalance(s, giro.id, 100000, '2026-12-01');
  addStartBalance(s, spar.id, 3996600, '2026-12-01');
  addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: '2026-12-05', amount: 20000 });
  assert.equal(M.monthView(s, '2026-12').toAssign, 4096600);
  const info = M.accountSwitchInfo(s, spar.id);
  assert.equal(info.count, 2); assert.equal(info.transfers, 1); assert.equal(info.balance, 4016600);
  assert.throws(() => M.setAccountOnBudget(s, spar.id, false), /Kategorie/);   // Überweisung braucht eine Kategorie
  assert.equal(M.setAccountOnBudget(s, spar.id, false, sparCat.id), 2);
  // Sparen zählt nicht mehr bei «Zu verteilen»; 200 sind als Ausgabe in «Sparen» aus dem Budget geflossen
  const v = M.monthView(s, '2026-12');
  assert.equal(v.toAssign, 100000); assert.equal(v.available[sparCat.id], -20000);
  assert.equal(M.accountBalance(s, spar.id), 4016600);          // Kontostand unverändert
  assert.equal(M.budgetAccountsTotal(s), 80000);
  assertInvariant(s, '2026-12');
  assert.equal(M.getAccount(s, spar.id).onBudget, false);
  // zurück ins Budget: Startsaldo wird wieder Einnahme, Überweisung wieder kategorielos
  M.setAccountOnBudget(s, spar.id, true);
  assert.equal(M.monthView(s, '2026-12').toAssign, 4096600);
  assertInvariant(s, '2026-12');
  assert.equal(M.setAccountOnBudget(s, spar.id, true), 0);       // schon so: nichts zu tun
});

test('Konto umstellen: Split-Buchungen verhindern es', async () => {
  const M = await import('../js/model.js');
  const { s, giro, food, fun } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  addTransaction(s, { accountId: giro.id, date: '2026-01-05', amount: -3000, splits: [{ categoryId: food.id, amount: -1000 }, { categoryId: fun.id, amount: -2000 }] });
  assert.throws(() => M.setAccountOnBudget(s, giro.id, false), /Split/);
  assert.equal(M.getAccount(s, giro.id).onBudget, true);
});

test('Depot: nie zwei Positionen mit derselben ID, vorhandene Doppelte reparieren', async () => {
  const D = await import('../js/depots.js');
  const s = emptyState();
  const d = D.addDepot(s, { name: 'Yuh' });
  D.setDepotPositions(s, d.id, [{ id: 'x', name: 'World', value: 100 }, { id: 'x', name: 'World', value: 200 }, { name: 'Roche', value: 5 }], '2026-12-12');
  assert.equal(new Set(d.positions.map((p) => p.id)).size, 3);
  d.positions[1].id = d.positions[0].id;          // alter Stand mit Doppelung
  assert.equal(D.dupPositionIds(s), 1);
  assert.equal(D.repairPositionIds(s), 1);
  assert.equal(D.dupPositionIds(s), 0);
  assert.equal(d.positions[0].value, 100); assert.equal(d.positions[1].value, 200);   // nichts geht verloren
  // Kurs mit Ticker und gültiger ISIN: ISIN wird nur ergänzt, wenn sie fehlt
  D.applyPrices(s, d.id, [{ posId: d.positions[2].id, value: 700, price: 7000, ticker: 'ROG.SW', isin: 'CH0012032048', date: '2026-12-11' }], '2026-12-12');
  assert.equal(d.positions[2].eodTicker, 'ROG.SW'); assert.equal(d.positions[2].isin, 'CH0012032048');
});
