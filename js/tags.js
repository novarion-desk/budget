// Stichwörter (Tags) stehen als #Wort in der Notiz einer Buchung. Kein neues Datenfeld nötig: funktioniert auch auf älteren Geräten.
import { monthOf } from './format.js';

const RE = /(^|[\s,;])#([\p{L}\p{N}_-]+)/gu;
/** Stichwörter einer Notiz, ohne Doppelte (Gross-/Kleinschreibung egal, die erste Schreibweise gewinnt). */
export function extractTags(memo) {
  const out = [], seen = new Set();
  for (const m of String(memo || '').matchAll(RE)) { const k = m[2].toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(m[2]); } }
  return out;
}
export const hasTag = (t, tag) => extractTags(t.memo).some((x) => x.toLowerCase() === String(tag).toLowerCase());

/** Alle Stichwörter mit Anzahl Buchungen, häufigste zuerst. */
export function allTags(s) {
  const n = new Map();
  for (const t of s.transactions) for (const tag of extractTags(t.memo)) { const k = tag.toLowerCase(); const e = n.get(k) || { tag, count: 0 }; e.count++; n.set(k, e); }
  return [...n.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'de'));
}

/** Ausgaben (netto) pro Stichwort in den Monaten, nur Budget-Konten, ohne Überweisungen. [{tag, amount, count}] absteigend. */
export function tagTotals(s, months) {
  const set = new Set(months), on = new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));
  const sum = new Map();
  for (const t of s.transactions) {
    if (!on.has(t.accountId) || t.transferTxnId || !set.has(monthOf(t.date))) continue;
    for (const tag of extractTags(t.memo)) {
      const k = tag.toLowerCase(), e = sum.get(k) || { tag, amount: 0, count: 0 };
      e.amount -= t.amount; e.count++; sum.set(k, e);
    }
  }
  return [...sum.values()].filter((e) => e.amount !== 0).sort((a, b) => b.amount - a.amount);
}
