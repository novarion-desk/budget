// Depots / Portfolios: ausserhalb des Budgets, nur Wert (kein Buchungsfluss). Reines JavaScript, läuft auch in Node.
// state.depots = [{id, name, bank, closed, value (Rappen), positions: [{id, name, qty, value}], history: [{date, value}]}]
// Zusätzliches Feld: ältere Geräte behalten es beim Abgleich unverändert (sie kennen es nur nicht).
import { uid, getAccount, accountBalance } from './model.js';
import { lastDayOfMonth } from './format.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const getDepot = (s, id) => (s.depots || []).find((d) => d.id === id);
export const depotValue = (d) => d.value || 0;

function need(s, id) { const d = getDepot(s, id); if (!d) throw new Error('Depot nicht gefunden.'); return d; }
function note(d, date, value) {
  d.history = (d.history || []).filter((h) => h.date !== date);
  d.history.push({ date, value });
  d.history.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function addDepot(s, { name, bank = '' }) {
  name = String(name || '').trim();
  if (!name) throw new Error('Bitte einen Namen eingeben.');
  if (!s.depots) s.depots = [];
  const d = { id: uid(), name, bank: String(bank || '').trim(), closed: false, value: 0, positions: [], history: [] };
  s.depots.push(d);
  return d;
}
export function updateDepot(s, id, patch) {
  const d = need(s, id);
  if ('name' in patch) { const n = String(patch.name || '').trim(); if (!n) throw new Error('Bitte einen Namen eingeben.'); d.name = n; }
  if ('bank' in patch) d.bank = String(patch.bank || '').trim();
  if ('closed' in patch) d.closed = !!patch.closed;
  return d;
}
export function deleteDepot(s, id) { need(s, id); s.depots = s.depots.filter((d) => d.id !== id); }

/** Gesamtwert von Hand eintragen (Wertänderung, kein Buchungsfluss). */
export function setDepotValue(s, id, value, date) {
  const d = need(s, id);
  if (!Number.isInteger(value) || value < 0) throw new Error('Ungültiger Wert.');
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  d.value = value; note(d, date, value);
  return d;
}
/** Positionen ersetzen. Der Gesamtwert ist die Summe der Positionen. */
export function setDepotPositions(s, id, positions, date) {
  const d = need(s, id);
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  const list = positions.map((p) => ({ id: p.id || uid(), name: String(p.name || '').trim(), qty: p.qty == null || p.qty === '' ? null : Number(p.qty), value: Math.max(0, Math.round(p.value || 0)) })).filter((p) => p.name || p.value);
  d.positions = list;
  d.value = list.reduce((n, p) => n + p.value, 0);
  note(d, date, d.value);
  return d;
}

export function depotValueAt(d, date) {
  let v = 0;
  for (const h of d.history || []) if (h.date <= date) v = h.value; else break;
  return v;
}

/** Konten und Depots nebeneinander: {accounts: [...], depots: [...], accountsTotal, depotsTotal, total}. */
export function overview(s, today) {
  const accounts = s.accounts.filter((a) => !a.closed).map((a) => ({ id: a.id, name: a.name, onBudget: a.onBudget, value: accountBalance(s, a.id, today) }));
  const depots = (s.depots || []).filter((d) => !d.closed).map((d) => ({ id: d.id, name: d.name, value: depotValue(d) }));
  const accountsTotal = accounts.reduce((n, x) => n + x.value, 0), depotsTotal = depots.reduce((n, x) => n + x.value, 0);
  return { accounts, depots, accountsTotal, depotsTotal, total: accountsTotal + depotsTotal };
}

/** Gesamtvermögen am Ende jedes Monats: alle Konten + Depots (letzter eingetragener Wert bis dahin). */
export function totalSeries(s, months) {
  return months.map((month) => {
    const end = lastDayOfMonth(month);
    const acc = s.accounts.reduce((n, a) => n + accountBalance(s, a.id, end), 0);
    const dep = (s.depots || []).reduce((n, d) => n + depotValueAt(d, end), 0);
    return { month, accounts: acc, depots: dep, total: acc + dep };
  });
}

// ---------------------------------------------------------------- Screenshot-Import (KI)
export const DEPOT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    depot: { type: 'STRING' },
    waehrung: { type: 'STRING' },
    gesamtwert: { type: 'NUMBER' },
    positionen: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, anzahl: { type: 'NUMBER' }, wert: { type: 'NUMBER' } }, required: ['name', 'wert'] } }
  },
  required: ['positionen']
};
export const depotPrompt = () => `Du liest den Screenshot eines Wertschriften-Depots (E-Banking, Broker, Fonds) für eine Haushaltsbuch-App in der Schweiz.
Gib zurück:
- depot: Name des Depots, falls sichtbar, sonst leer.
- waehrung: Währung der Werte (z. B. CHF, USD).
- gesamtwert: Gesamtwert des Depots, falls ausgewiesen.
- positionen: pro Zeile ein Wertpapier: name (kurz, z. B. «Nestlé N»), anzahl (Stückzahl, falls sichtbar), wert (aktueller Marktwert der ganzen Position als Zahl, ohne Tausendertrennzeichen).
Erfinde nichts. Lass Zeilen weg, die du nicht lesen kannst. Zeilen wie «Total» oder «Cash» nicht als Position, ausser Cash ist eine eigene Zeile mit Betrag.`;

/** KI-Antwort in {name, positions: [{name, qty, value}], total, warnings} übersetzen (Rappen). */
export function mapDepotResult(r) {
  const warnings = [];
  const positions = (r && Array.isArray(r.positionen) ? r.positionen : []).map((p) => ({
    name: String(p.name || '').trim(),
    qty: p.anzahl == null || !isFinite(Number(p.anzahl)) ? null : Number(p.anzahl),
    value: Math.round(Math.abs(Number(p.wert) || 0) * 100)
  })).filter((p) => p.name || p.value);
  const sum = positions.reduce((n, p) => n + p.value, 0);
  const total = r && r.gesamtwert ? Math.round(Math.abs(Number(r.gesamtwert)) * 100) : sum;
  const cur = String((r && r.waehrung) || '').trim().toUpperCase();
  if (cur && cur !== 'CHF') warnings.push('Die Werte sind in ' + cur + ', nicht in CHF. Bitte umrechnen, bevor du speicherst.');
  if (r && r.gesamtwert && positions.length && Math.abs(sum - total) > Math.max(100, total * 0.01)) warnings.push('Die Summe der Positionen (CHF ' + (sum / 100).toFixed(2) + ') weicht vom Gesamtwert auf dem Bild (CHF ' + (total / 100).toFixed(2) + ') ab. Bitte prüfen.');
  if (!positions.length) warnings.push('Keine Positionen erkannt.');
  return { name: String((r && r.depot) || '').trim(), positions, total, warnings };
}
export { getAccount };
