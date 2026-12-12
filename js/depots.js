// Depots / Portfolios: ausserhalb des Budgets, nur Wert (kein Buchungsfluss). Reines JavaScript, läuft auch in Node.
// state.depots = [{id, name, bank, closed, value (Rappen), positions: [{id, name, qty, value, isin?, note?, group?, currency?, price?, priceDate?, priceSource?}], history: [{date, value}]}]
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
const clean = (x) => String(x == null ? '' : x).trim();
/** Position bereinigen. Optionale Felder (isin, note, group, currency, price, …) werden nur gesetzt, wenn sie einen Wert haben. */
export function normPos(p) {
  const o = { id: p.id || uid(), name: clean(p.name), qty: p.qty == null || p.qty === '' ? null : Number(p.qty), value: Math.max(0, Math.round(p.value || 0)) };
  const isin = clean(p.isin).replace(/\s+/g, '').toUpperCase(); if (isin) o.isin = isin;
  if (clean(p.note)) o.note = clean(p.note);
  if (clean(p.group)) o.group = clean(p.group);
  const cur = clean(p.currency).toUpperCase(); if (cur) o.currency = cur;
  if (p.price) { o.price = Math.round(p.price); if (p.priceDate) o.priceDate = p.priceDate; if (p.priceSource) o.priceSource = clean(p.priceSource); if (p.priceNative) { o.priceNative = Number(p.priceNative); o.priceCur = clean(p.priceCur).toUpperCase(); } }
  return o;
}
/** ISIN: 2 Buchstaben, 9 Zeichen, 1 Prüfziffer (Luhn über die in Zahlen umgewandelten Zeichen). */
export function validIsin(x) {
  const s = clean(x).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
  const digits = s.split('').map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) { let n = +digits[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}

/**
 * Übersicht: alle Positionen offener Depots, gruppiert nach «depot» (Anbieter/Depot), «group» (eigene Gruppe, z. B. «Kinder») oder «currency».
 * only: nur Positionen dieser Gruppe (leer = alle; '\u0000' = ohne Gruppe). Gibt {total, groups: [{key, label, value, share, items: [{depotId, depotName, ...Position}]}], allGroups: [Namen]}.
 */
export const NO_GROUP = '\u0000';
export function groupPositions(s, by = 'depot', only = '') {
  const items = [];
  const allGroups = new Set();
  for (const d of (s.depots || []).filter((x) => !x.closed)) {
    const base = d.positions.length ? d.positions : (d.value ? [{ id: d.id, name: '(ohne Positionen)', value: d.value, qty: null, bare: true }] : []);
    for (const p of base) { if (p.group) allGroups.add(p.group); items.push({ ...p, depotId: d.id, depotName: d.name, bank: d.bank || '' }); }
  }
  const sel = only ? items.filter((p) => (only === NO_GROUP ? !p.group : p.group === only)) : items;
  const map = new Map();
  for (const p of sel) {
    const key = by === 'group' ? (p.group || NO_GROUP) : by === 'currency' ? (p.currency || 'CHF') : p.depotId;
    const label = by === 'group' ? (p.group || 'Ohne Gruppe') : by === 'currency' ? (p.currency || 'CHF') : p.depotName + (p.bank ? ' · ' + p.bank : '');
    const g = map.get(key) || { key, label, value: 0, items: [] };
    g.value += p.value; g.items.push(p); map.set(key, g);
  }
  const total = sel.reduce((n, p) => n + p.value, 0);
  const groups = [...map.values()].sort((a, b) => b.value - a.value).map((g) => ({ ...g, share: total ? g.value / total : 0, items: g.items.sort((a, b) => b.value - a.value) }));
  return { total, groups, allGroups: [...allGroups].sort((a, b) => a.localeCompare(b, 'de')) };
}

/** Neue Kurse übernehmen: updates = [{posId, price (Rappen pro Stück), value (Rappen), date, source}]. Gesamtwert = Summe der Positionen. */
export function applyPrices(s, depotId, updates, date) {
  const d = need(s, depotId);
  let n = 0;
  for (const u of updates) {
    const p = d.positions.find((x) => x.id === u.posId);
    if (!p || !Number.isFinite(u.value) || u.value < 0) continue;
    p.value = Math.round(u.value);
    if (u.price) { p.price = Math.round(u.price); p.priceDate = u.date || date; if (u.source) p.priceSource = clean(u.source).slice(0, 120); if (u.native && u.cur && u.cur !== 'CHF') { p.priceNative = Number(u.native); p.priceCur = u.cur; } else { delete p.priceNative; delete p.priceCur; } }
    n++;
  }
  if (n) { d.value = d.positions.reduce((t, p) => t + p.value, 0); note(d, date, d.value); }
  return n;
}

// ---------------------------------------------------------------- Kurse aktualisieren (KI), Umrechnung in CHF mit EZB-Kursen
/** mode: 'search' (Websuche) oder 'knowledge' (nur Wissen der KI, evtl. veraltet). Die KI nennt den Kurs in der Börsenwährung, die App rechnet um. */
export const pricePrompt = (positions, today, mode = 'search') => `Heute ist ${today}. ${mode === 'search' ? 'Suche mit der Websuche' : 'Nenne aus deinem Wissen (ohne Websuche)'} den ${mode === 'search' ? 'aktuellen Kurs (letzter Schlusskurs oder Börsenkurs)' : 'zuletzt bekannten Kurs'} pro Stück für diese Wertpapiere und gib NUR ein JSON-Objekt zurück, ohne Text davor oder danach:
{"kurse":[{"id":"<id>","kurs":123.45,"waehrung":"USD","datum":"YYYY-MM-DD","quelle":"Seite oder Börse","sicher":true}]}
Regeln: kurs ist der Kurs pro Stück in der Währung der Börsenkotierung. Ist bei der Position eine Währung angegeben, nimm die Kotierung in dieser Währung. Rechne NICHT in CHF um, das macht die App. Kurse in Pence (GBX) bitte als GBX angeben. datum ist das Datum des Kurses (${mode === 'search' ? 'heute oder letzter Handelstag' : 'so genau wie du es weisst, sonst leer'}). «sicher» ist false, wenn das Wertpapier nicht eindeutig gefunden wurde${mode === 'search' ? ', der Kurs älter als eine Woche ist' : ' oder dein Wissen veraltet sein kann'} oder du unsicher bist. Kein Kurs bekannt: kurs null. Erfinde nie einen Kurs.
Wertpapiere:
${positions.map((p) => `- id ${p.id}: ${p.name}${p.isin ? ', ISIN ' + p.isin : ''}${p.currency ? ', Währung ' + p.currency : ''}`).join('\n')}`;

/**
 * Antwort der KI (Objekt) in Vorschläge übersetzen. fx: {USD: CHF pro 1 USD, …} (EZB), optional.
 * Ergebnis je Position: {posId, price (CHF-Rappen pro Stück), value, native, cur, date, source, sure, warning, none}.
 */
export function mapPrices(r, positions, fx = {}) {
  const out = [];
  const list = r && Array.isArray(r.kurse) ? r.kurse : [];
  const none = (p, k, warning) => out.push({ posId: p.id, price: 0, value: p.value, date: clean(k && k.datum), source: clean(k && k.quelle), sure: false, warning, none: true });
  for (const p of positions) {
    const k = list.find((x) => String(x.id) === String(p.id));
    if (!k || k.kurs == null || !isFinite(Number(k.kurs)) || Number(k.kurs) <= 0) { none(p, k, 'Kein Kurs gefunden.'); continue; }
    let native = Number(k.kurs), cur = clean(k.waehrung).toUpperCase() || clean(p.currency).toUpperCase() || 'CHF';
    if (cur === 'GBX' || clean(k.waehrung) === 'GBp') { native /= 100; cur = 'GBP'; }
    let rate = cur === 'CHF' ? 1 : fx[cur];
    let warning = '';
    if (!(rate > 0)) { none(p, k, 'Wechselkurs ' + cur + '→CHF nicht verfügbar.'); continue; }
    if (cur !== 'CHF') warning = `${native.toFixed(2)} ${cur} × ${rate.toFixed(4)} (EZB-Kurs).`;
    if (p.qty == null || !(p.qty > 0)) { none(p, k, 'Anzahl fehlt, der Wert kann nicht berechnet werden.'); continue; }
    const chf = native * rate;
    out.push({ posId: p.id, price: Math.round(chf * 100), value: Math.round(chf * p.qty * 100), native, cur, date: /^\d{4}-\d{2}-\d{2}$/.test(clean(k.datum)) ? clean(k.datum) : '', source: clean(k.quelle), sure: k.sicher !== false, warning });
  }
  return out;
}

/** Positionen ersetzen. Der Gesamtwert ist die Summe der Positionen. */
export function setDepotPositions(s, id, positions, date) {
  const d = need(s, id);
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  const list = positions.map(normPos).filter((p) => p.name || p.value);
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
    positionen: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, isin: { type: 'STRING' }, anzahl: { type: 'NUMBER' }, wert: { type: 'NUMBER' } }, required: ['name', 'wert'] } }
  },
  required: ['positionen']
};
export const depotPrompt = () => `Du liest den Screenshot eines Wertschriften-Depots (E-Banking, Broker, Fonds) für eine Haushaltsbuch-App in der Schweiz.
Gib zurück:
- depot: Name des Depots, falls sichtbar, sonst leer.
- waehrung: Währung der Werte (z. B. CHF, USD).
- gesamtwert: Gesamtwert des Depots, falls ausgewiesen.
- positionen: pro Zeile ein Wertpapier: name (kurz, z. B. «Nestlé N»), isin (12-stellig, nur wenn sichtbar), anzahl (Stückzahl, falls sichtbar), wert (aktueller Marktwert der ganzen Position als Zahl, ohne Tausendertrennzeichen).
Erfinde nichts. Lass Zeilen weg, die du nicht lesen kannst. Zeilen wie «Total» oder «Cash» nicht als Position, ausser Cash ist eine eigene Zeile mit Betrag.`;

/** KI-Antwort in {name, positions: [{name, qty, value}], total, warnings} übersetzen (Rappen). */
export function mapDepotResult(r) {
  const warnings = [];
  const positions = (r && Array.isArray(r.positionen) ? r.positionen : []).map((p) => ({
    name: String(p.name || '').trim(),
    isin: String(p.isin || '').trim(),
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
