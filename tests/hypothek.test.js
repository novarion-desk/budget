import { test } from 'node:test';
import assert from 'node:assert/strict';
import { houseCalc } from '../js/wealth.js';

const base = { sources: [{ use: true, amount: 40000000 }], transferPct: 4, income: 27000000 };

test('Hypothek aus Lohn: Tragbarkeit liegt knapp unter 33 %', () => {
  const r = houseCalc({ ...base, autoMortgage: true });
  assert.ok(r.maxByIncome > 0);
  assert.equal(r.mortgage, r.maxByIncome);
  assert.ok(r.afford.ratio <= 33.01 && r.afford.ratio > 32.5, 'Tragbarkeit ' + r.afford.ratio);
});

test('Hypothek aus Lohn: Zins und Grenze änderbar', () => {
  const a = houseCalc({ ...base, autoMortgage: true });
  assert.ok(houseCalc({ ...base, autoMortgage: true, rate: 4 }).mortgage > a.mortgage);
  assert.ok(houseCalc({ ...base, autoMortgage: true, maxRatio: 35 }).mortgage > a.mortgage);
});

test('Von Hand eingetragene Hypothek bleibt, Tragbarkeit wird für sie gerechnet', () => {
  const r = houseCalc({ ...base, mortgage: 140000000 });
  assert.equal(r.mortgage, 140000000);
  assert.ok(r.afford.ratio > 0);
  assert.ok(r.maxByIncome > 0);
});

test('Ohne Lohn gibt es keine automatische Hypothek', () => {
  const r = houseCalc({ sources: base.sources, income: 0, autoMortgage: true, mortgage: 5000000 });
  assert.equal(r.maxByIncome, null);
  assert.equal(r.mortgage, 5000000);
});

test('Notar Kauf wird immer von den Eigenmitteln abgezogen, ohne Haus-Verkauf', () => {
  const a = houseCalc({ sources: [{ use: true, amount: 10000000 }], mortgage: 0 });
  const b = houseCalc({ sources: [{ use: true, amount: 10000000 }], mortgage: 0, notary: 250000, notaryBuy: 250000 });
  assert.equal(a.own, 10000000);
  assert.equal(b.own, 10000000 - 250000); // Notar Verkauf zählt nur mit Haus, Notar Kauf immer
  assert.equal(b.notaryBuy, 250000); assert.equal(b.notary, 0);
});
