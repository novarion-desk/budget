import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../js/model.js';
import * as D from '../js/depots.js';
import * as W from '../js/wealth.js';
import { composition, depotMix, hasHistory } from '../js/wealthmix.js';
import { donut } from '../js/charts.js';

test('Anlageklasse wird aus dem Namen vorgeschlagen und ist änderbar', () => {
  assert.equal(D.guessClass('iShares Swiss Bond Index'), 'bond');
  assert.equal(D.guessClass('Xetra-Gold'), 'gold');
  assert.equal(D.guessClass('Vanguard FTSE All-World ETF'), 'fund');
  assert.equal(D.guessClass('Nestlé N'), 'stock');
  assert.equal(D.classOf({ name: 'Nestlé N', assetClass: 'bond' }), 'bond');
  assert.equal(D.normPos({ name: 'x', value: 1, assetClass: 'quatsch' }).assetClass, undefined);
  assert.equal(D.normPos({ name: 'x', value: 1, assetClass: 'gold' }).assetClass, 'gold');
});

test('Depot-Aufteilung nach Klasse, Währung und Zusammensetzung', () => {
  const s = emptyState(); const t = '2026-12-12';
  const d = D.addDepot(s, { name: 'Yuh' });
  D.setDepotPositions(s, d.id, [{ name: 'Nestlé N', value: 100000, currency: 'CHF' }, { name: 'Swiss Bond ETF', value: 50000, currency: 'EUR' }, { name: 'Gold', value: 50000, assetClass: 'gold' }], t);
  W.addItem(s, { kind: 'house', name: 'Haus', value: 500000, date: t });
  W.addItem(s, { kind: 'mortgage', name: 'Hyp', value: 300000, date: t });
  const byClass = depotMix(s, 'class');
  assert.equal(byClass.total, 200000);
  assert.deepEqual(byClass.slices.map((x) => x.label).sort(), ['Aktien', 'Gold / Rohstoffe', 'Obligationen']);
  assert.equal(depotMix(s, 'currency').slices.length, 2);
  const c = composition(s, t);
  assert.equal(c.total, 700000);
  assert.equal(c.debtTotal, 300000);
  assert.equal(c.net, 400000);
  assert.equal(c.slices[0].label, 'Haus / Immobilie');
  assert.equal(hasHistory([{ net: 1 }, { net: 1 }]), false);
  assert.equal(hasHistory([{ net: 1 }, { net: 2 }]), true);
});

test('Ringdiagramm: ein Stück pro Eintrag, auch bei nur einem', () => {
  assert.equal((donut([{ label: 'a', value: 3 }, { label: 'b', value: 1 }]).match(/class="mark"/g) || []).length, 2);
  assert.match(donut([{ label: 'a', value: 5 }]), /<circle/);
});
