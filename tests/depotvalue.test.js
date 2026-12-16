import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../js/model.js';
import * as D from '../js/depots.js';
import { targetGap } from '../js/wealth.js';

test('posValue: Anzahl × Kurs pro Stück (12 × 280.- = 3360.-)', () => {
  assert.equal(D.posValue(12, 28000), 336000);
  assert.equal(D.posValue(0.5, 28001), 14001);
  assert.equal(D.posValue(null, 28000), null);
  assert.equal(D.posValue(12, 0), null);
});

test('Depot: Position mit Anzahl und Kurs ergibt den richtigen Gesamtwert', () => {
  const s = emptyState();
  const d = D.addDepot(s, { name: 'Neon' });
  D.setDepotPositions(s, d.id, [{ name: 'FTSE', qty: 12, price: 28000, value: D.posValue(12, 28000) }], '2026-12-16');
  assert.equal(D.getDepot(s, d.id).value, 336000);
});

test('targetGap: noch nötig, genau erreicht, darüber, ohne Ziel', () => {
  assert.deepEqual(targetGap(100000, 150000), { missing: 50000, over: 0, state: 'short' });
  assert.deepEqual(targetGap(150000, 150000), { missing: 0, over: 0, state: 'reached' });
  assert.deepEqual(targetGap(170000, 150000), { missing: 0, over: 20000, state: 'over' });
  assert.equal(targetGap(100000, 0).state, 'none');
});

import { requiredOwn, priceFromOwn } from '../js/wealth.js';
test('Hauspreis: nötige Eigenmittel und möglicher Preis', () => {
  assert.equal(requiredOwn(100000000, 20), 20000000);
  assert.equal(priceFromOwn(20000000, 20), 100000000);
  assert.equal(priceFromOwn(5000000, 0), 0);
  const need = requiredOwn(100000000, 20);
  assert.deepEqual(targetGap(15000000, need), { missing: 5000000, over: 0, state: 'short' });
  assert.equal(targetGap(25000000, need).over, 5000000);
});
