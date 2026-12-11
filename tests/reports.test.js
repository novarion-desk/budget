// Prüfungen der Berichtsberechnungen und der Diagramme. Ausführen: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, addAccount, addGroup, addCategory, addTransaction, addTransfer, addStartBalance, INCOME } from '../js/model.js';
import { periodMonths, trendMonths, spendingByCategory, topWithRest, incomeVsExpenses, netWorthSeries, periodTotals, ageOfMoney } from '../js/reports.js';
import { niceScale, barsH, groupedBars, lineChart, compactAmount } from '../js/charts.js';
import { demoState } from '../js/seed.js';

function setup() {
  const s = emptyState();
  const giro = addAccount(s, { name: 'Privat', type: 'checking' });
  const spar = addAccount(s, { name: 'Sparen', type: 'savings' });
  const aus = addAccount(s, { name: 'Depot', type: 'savings', onBudget: false });
  const g = addGroup(s, 'Alltag');
  const food = addCategory(s, g.id, 'Essen');
  const rent = addCategory(s, g.id, 'Miete');
  const fun = addCategory(s, g.id, 'Freizeit');
  return { s, giro, spar, aus, food, rent, fun };
}
const tx = (s, acc, date, amount, categoryId, extra = {}) => addTransaction(s, { accountId: acc.id ?? acc, date, amount, categoryId, payee: 'X', ...extra });

test('Zeiträume reichen über den Jahreswechsel', () => {
  assert.deepEqual(periodMonths('month', '2026-12'), ['2026-12']);
  assert.deepEqual(periodMonths('quarter', '2026-02'), ['2025-12', '2026-01', '2026-02']);
  assert.equal(periodMonths('year', '2026-06').length, 12);
  assert.equal(periodMonths('year', '2026-06')[0], '2025-07');
  assert.equal(trendMonths('month', '2026-03').length, 6);
  assert.equal(trendMonths('year', '2026-03').length, 12);
});

test('Ausgaben nach Kategorie: netto, mit Splits, ohne Einnahmen und andere Monate', () => {
  const { s, giro, aus, food, rent, fun } = setup();
  tx(s, giro, '2026-03-01', 500000, INCOME);
  tx(s, giro, '2026-03-02', -150000, rent.id);
  tx(s, giro, '2026-03-05', -8000, food.id);
  tx(s, giro, '2026-03-09', 2000, food.id);                       // Rückerstattung: Netto 60.00
  addTransaction(s, { accountId: giro.id, date: '2026-03-10', amount: -10000, splits: [{ categoryId: food.id, amount: -6000 }, { categoryId: fun.id, amount: -4000 }] });
  tx(s, giro, '2026-04-01', -9999, food.id);                       // anderer Monat
  tx(s, aus, '2026-03-03', -77777, null);                          // Konto ausserhalb des Budgets: zählt nicht
  const r = spendingByCategory(s, ['2026-03']);
  assert.deepEqual(r.items.map((i) => [i.name, i.amount]), [['Miete', 150000], ['Essen', 12000], ['Freizeit', 4000]]);
  assert.equal(r.total, 166000);
  assert.equal(spendingByCategory(s, ['2026-03', '2026-04']).items.find((i) => i.name === 'Essen').amount, 21999);
});

test('Kategorien mit Netto-Rückerstattung erscheinen nicht, «Übrige» fasst den Rest zusammen', () => {
  const { s, giro, food, fun } = setup();
  tx(s, giro, '2026-03-02', 5000, food.id);
  tx(s, giro, '2026-03-02', -100, fun.id);
  assert.deepEqual(spendingByCategory(s, ['2026-03']).items.map((i) => i.name), ['Freizeit']);
  const many = Array.from({ length: 12 }, (_, i) => ({ categoryId: 'c' + i, name: 'K' + i, groupName: '', amount: 1200 - i * 100 }));
  const t = topWithRest(many, 8);
  assert.equal(t.length, 9);
  assert.equal(t[8].name, 'Übrige (4)');
  assert.equal(t[8].amount, many.slice(8).reduce((n, i) => n + i.amount, 0));
  assert.equal(topWithRest(many.slice(0, 9), 8).length, 9);            // nur eine übrig: keine Sammelzeile
});

test('Einnahmen gegen Ausgaben: Startsaldo und Überweisungen zählen nicht als Einnahme oder Ausgabe', () => {
  const { s, giro, spar, aus, food } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  tx(s, giro, '2026-01-25', 600000, INCOME);
  tx(s, giro, '2026-01-26', -20000, food.id);
  addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: '2026-01-27', amount: 50000 });
  addTransfer(s, { fromAccountId: giro.id, toAccountId: aus.id, date: '2026-02-01', amount: 30000, categoryId: food.id });
  tx(s, giro, '2026-02-25', 600000, INCOME);
  const r = incomeVsExpenses(s, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(r.map((x) => [x.income, x.expenses, x.net]), [[600000, 20000, 580000], [600000, 30000, 570000], [0, 0, 0]]);
  assert.deepEqual(periodTotals(s, ['2026-01', '2026-02']), { income: 1200000, expenses: 50000, net: 1150000 });
});

test('Gesamtvermögen: Stand der Budget-Konten am Monatsende', () => {
  const { s, giro, spar, aus, food } = setup();
  addStartBalance(s, giro.id, 100000, '2026-01-10');
  tx(s, giro, '2026-01-31', -5000, food.id);
  addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: '2026-02-03', amount: 40000 });   // bleibt im Budget
  addTransfer(s, { fromAccountId: spar.id, toAccountId: aus.id, date: '2026-03-01', amount: 10000, categoryId: food.id });  // verlässt das Budget
  const r = netWorthSeries(s, ['2025-12', '2026-01', '2026-02', '2026-03']);
  assert.deepEqual(r.map((x) => x.total), [0, 95000, 95000, 85000]);
});

test('Alter des Geldes: FIFO, gewichtet, Startsaldo ohne Alter', () => {
  const { s, giro, food } = setup();
  tx(s, giro, '2026-01-01', 100000, INCOME);
  tx(s, giro, '2026-01-31', 100000, INCOME);
  tx(s, giro, '2026-02-10', -50000, food.id);       // 40 Tage alt (aus Lot 1)
  tx(s, giro, '2026-03-02', -70000, food.id);       // 50000 aus Lot 1 (60 Tage), 20000 aus Lot 2 (30 Tage)
  const first = ageOfMoney(s, '2026-02-10');
  assert.deepEqual(first, { days: 40, samples: 1 });
  const both = ageOfMoney(s, '2026-03-02');
  const expected = Math.round((50000 * 40 + 50000 * 60 + 20000 * 30) / 120000);
  assert.deepEqual(both, { days: expected, samples: 2 });
  assert.equal(expected, 47);
});

test('Alter des Geldes: nur die letzten 10 Ausgaben, Zugänge vor Ausgaben am selben Tag, Überziehung', () => {
  const { s, giro, food } = setup();
  tx(s, giro, '2026-01-01', 1000000, INCOME);
  for (let i = 0; i < 12; i++) tx(s, giro, `2026-02-${String(i + 1).padStart(2, '0')}`, -1000, food.id);
  const a = ageOfMoney(s, '2026-02-28');
  assert.equal(a.samples, 10);
  assert.equal(a.days, Math.round((33 + 34 + 35 + 36 + 37 + 38 + 39 + 40 + 41 + 42) / 10));  // Ausgaben 3.2. bis 12.2.: 33..42 Tage
  const t = setup();
  tx(t.s, t.giro, '2026-05-01', -3000, t.food.id);         // am selben Tag eingenommen und ausgegeben
  tx(t.s, t.giro, '2026-05-01', 3000, INCOME);
  assert.deepEqual(ageOfMoney(t.s, '2026-05-01'), { days: 0, samples: 1 });
  const o = setup();
  tx(o.s, o.giro, '2026-05-01', 1000, INCOME);
  tx(o.s, o.giro, '2026-05-11', -5000, o.food.id);          // überzogen: nur 1000 sind gedeckt
  assert.deepEqual(ageOfMoney(o.s, '2026-05-11'), { days: 10, samples: 1 });
});

test('Alter des Geldes: Startsalden zählen nicht, ohne Daten null', () => {
  const { s, giro, food } = setup();
  assert.deepEqual(ageOfMoney(s, '2026-06-01'), { days: null, samples: 0 });
  addStartBalance(s, giro.id, 100000, '2026-01-01');
  tx(s, giro, '2026-03-01', -20000, food.id);
  assert.deepEqual(ageOfMoney(s, '2026-06-01'), { days: null, samples: 0 });
  tx(s, giro, '2026-03-05', 30000, INCOME);
  tx(s, giro, '2026-03-20', -90000, food.id);               // zuerst den Rest des Startsaldos (80000), dann 10000 aus der Einnahme (15 Tage)
  assert.deepEqual(ageOfMoney(s, '2026-06-01'), { days: 15, samples: 1 });
});

// ---------------------------------------------------------------- Diagramme
test('Skala: schöne Achsenwerte', () => {
  const a = niceScale(0, 4300, 4);
  assert.equal(a.min, 0); assert.ok(a.max >= 4300 && a.max <= 6000);
  assert.deepEqual(a.ticks, [0, 2000, 4000, 6000].slice(0, a.ticks.length));
  assert.equal(a.ticks[a.ticks.length - 1], a.max);
  const n = niceScale(0, 123456, 4);
  assert.equal(n.min, 0); assert.ok(n.max >= 123456); assert.ok(n.ticks.length >= 3);
  const neg = niceScale(-5000, 20000, 4);
  assert.ok(neg.min <= -5000 && neg.max >= 20000);
  const flat = niceScale(0, 0, 4);
  assert.ok(flat.max > flat.min);
});

test('Kompakte Achsenbeschriftung', () => {
  assert.equal(compactAmount(0), '0');
  assert.equal(compactAmount(123400), "1'234");
  assert.equal(compactAmount(-50000), '−500');
});

const noBad = (svg) => { assert.ok(!/NaN|undefined|Infinity/.test(svg), 'keine ungültigen Zahlen im SVG'); };

test('Balken (Kategorien): eine Zeile je Eintrag, Breite nach Wert, Beschriftung maskiert', () => {
  const items = [{ label: 'Miete <b>', value: 150000 }, { label: 'Essen', value: 75000 }, { label: 'Frei', value: 1 }];
  const svg = barsH(items, { width: 340 });
  noBad(svg);
  assert.equal((svg.match(/class="mark"/g) || []).length, 3);
  assert.ok(!svg.includes('<b>'));
  assert.ok(svg.includes('&lt;b&gt;'));
  const w = [...svg.matchAll(/class="bar s1"[^>]*width="([\d.]+)"/g)].map((m) => +m[1]);
  assert.equal(w.length, 3);
  assert.ok(w[0] > w[1] && w[1] > w[2] && w[2] >= 2, 'auch ein kleiner Wert bleibt sichtbar');
  assert.ok(Math.abs(w[0] / w[1] - 2) < 0.1);
});

test('Gruppierte Balken: je Monat ein Tippbereich, Ausgaben und Einnahmen, keine NaN bei leeren Daten', () => {
  const rows = ['2026-01', '2026-02', '2026-03'].map((m, i) => ({ label: m, a: i * 100000, b: 50000 }));
  const svg = groupedBars(rows, { width: 340 });
  noBad(svg);
  assert.equal((svg.match(/class="mark"/g) || []).length, 3);
  assert.ok(svg.includes('class="bar s1"') && svg.includes('class="bar s2"'));
  noBad(groupedBars(rows.map((r) => ({ ...r, a: 0, b: 0 })), { width: 340 }));
  noBad(groupedBars([], { width: 340 }));
});

test('Linie: ein Punkt je Monat, auch mit negativen Werten und konstanten Werten', () => {
  const pts = [{ label: 'Jan', value: -5000 }, { label: 'Feb', value: 20000 }, { label: 'Mär', value: 15000 }];
  const svg = lineChart(pts, { width: 340 });
  noBad(svg);
  assert.equal((svg.match(/class="mark pt/g) || []).length, 3);
  assert.ok(svg.includes('<path class="line l1"'));
  noBad(lineChart(pts.map((p) => ({ ...p, value: 100 })), { width: 340 }));
  noBad(lineChart([{ label: 'Jan', value: 5 }], { width: 340 }));
  noBad(lineChart([], { width: 340 }));
});

test('Demo-Daten ergeben sinnvolle Berichte', () => {
  const s = demoState('2026-12-11');
  const months = periodMonths('quarter', '2026-12');
  const r = spendingByCategory(s, months);
  assert.ok(r.items.length > 0 && r.total > 0);
  const t = periodTotals(s, months);
  assert.equal(t.net, t.income - t.expenses);
  assert.equal(typeof ageOfMoney(s, '2026-12-11').samples, 'number');
  assert.equal(netWorthSeries(s, trendMonths('month', '2026-12')).length, 6);
});
