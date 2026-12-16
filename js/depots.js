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
/** Wert einer Position in Rappen = Anzahl × Kurs pro Stück (Rappen). null, wenn Anzahl oder Kurs fehlen. */
export function posValue(qty, price) {
  const q = Number(qty), p = Number(price);
  return q > 0 && p > 0 ? Math.round(q * p) : null;
}
const clean = (x) => String(x == null ? '' : x).trim();
/** Anlageklassen (optionales Feld position.assetClass; ohne Eintrag schlägt die App aus dem Namen eine vor). */
export const CLASSES = { stock: 'Aktien', bond: 'Obligationen', fund: 'Fonds / ETF', realestate: 'Immobilien', gold: 'Gold / Rohstoffe', cash: 'Liquidität', other: 'Andere' };
export function guessClass(name) {
  const n = clean(name).toLowerCase();
  if (!n) return 'other';
  if (/gold|silber|silver|platin|rohstoff|commodit/.test(n)) return 'gold';
  if (/immobil|real estate|\breit\b|property|sima\b|ifca|swisscanto.*immo/.test(n)) return 'realestate';
  if (/bond|obligation|anleihe|treasur|fixed income|kassenobl|corporate|staatsanl/.test(n)) return 'bond';
  if (/geldmarkt|money market|festgeld|liquidit|\bcash\b/.test(n)) return 'cash';
  if (/\betf\b|ucits|fonds|\bfund\b|index|msci|ishares|vanguard|xtrackers|spdr|amundi|ftse|s&p|all-world|\bworld\b/.test(n)) return 'fund';
  return 'stock';
}
/** Wirksame Klasse einer Position: eigene Wahl, sonst Vorschlag aus dem Namen (Positionen ohne Namen: «Andere»). */
export const classOf = (p) => (CLASSES[p.assetClass] ? p.assetClass : p.bare ? 'other' : guessClass(p.name));
/** Position bereinigen. Optionale Felder (isin, note, group, currency, price, …) werden nur gesetzt, wenn sie einen Wert haben. */
export function normPos(p) {
  const o = { id: p.id || uid(), name: clean(p.name), qty: p.qty == null || p.qty === '' ? null : Number(p.qty), value: Math.max(0, Math.round(p.value || 0)) };
  const isin = clean(p.isin).replace(/\s+/g, '').toUpperCase(); if (isin) o.isin = isin;
  if (clean(p.note)) o.note = clean(p.note);
  if (clean(p.group)) o.group = clean(p.group);
  const cur = clean(p.currency).toUpperCase(); if (cur) o.currency = cur;
  if (CLASSES[p.assetClass]) o.assetClass = p.assetClass;
  if (clean(p.eodTicker)) o.eodTicker = clean(p.eodTicker).slice(0, 30);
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
    const key = by === 'class' ? classOf(p) : by === 'group' ? (p.group || NO_GROUP) : by === 'currency' ? (p.currency || 'CHF') : p.depotId;
    const label = by === 'class' ? CLASSES[classOf(p)] : by === 'group' ? (p.group || 'Ohne Gruppe') : by === 'currency' ? (p.currency || 'CHF') : p.depotName + (p.bank ? ' · ' + p.bank : '');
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
    if (u.ticker) p.eodTicker = clean(u.ticker).slice(0, 30);
    if (u.isin && !p.isin && validIsin(u.isin)) p.isin = clean(u.isin).replace(/\s+/g, '').toUpperCase();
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
    const posCur = clean(p.currency).toUpperCase().replace('GBX', 'GBP');
    let native = Number(k.kurs), cur = clean(k.waehrung).toUpperCase() || posCur, curCheck = '';
    if (!cur) { cur = 'CHF'; curCheck = 'Währung prüfen: weder Position noch KI nennen eine Währung, CHF ist nur angenommen.'; }
    if (cur === 'GBX' || clean(k.waehrung) === 'GBp') { native /= 100; cur = 'GBP'; }
    if (posCur && cur !== posCur) curCheck = `Währung prüfen: Position hat ${posCur}, die KI meldet ${cur}.`;
    let rate = cur === 'CHF' ? 1 : fx[cur];
    let warning = '';
    if (!(rate > 0)) { none(p, k, 'Wechselkurs ' + cur + '→CHF nicht verfügbar.'); continue; }
    if (cur !== 'CHF') warning = `${native.toFixed(2)} ${cur} × ${rate.toFixed(4)} (EZB-Kurs).`;
    if (curCheck) warning = (curCheck + ' ' + warning).trim();
    if (p.qty == null || !(p.qty > 0)) { none(p, k, 'Anzahl fehlt, der Wert kann nicht berechnet werden.'); continue; }
    const chf = native * rate;
    out.push({ posId: p.id, ticker: clean(k.ticker), isin: clean(k.isin), price: Math.round(chf * 100), value: Math.round(chf * p.qty * 100), native, cur, date: /^\d{4}-\d{2}-\d{2}$/.test(clean(k.datum)) ? clean(k.datum) : '', source: clean(k.quelle), sure: k.sicher !== false && !curCheck, warning });
  }
  return out;
}

/** Doppelte Positions-IDs (zwei Positionen mit derselben ID) zählen beziehungsweise reparieren: die zweite bekommt eine neue ID. */
export function dupPositionIds(s) {
  let n = 0;
  for (const d of s.depots || []) { const seen = new Set(); for (const p of d.positions) { if (seen.has(p.id)) n++; seen.add(p.id); } }
  return n;
}
export function repairPositionIds(s) {
  let n = 0;
  for (const d of s.depots || []) { const seen = new Set(); for (const p of d.positions) { if (seen.has(p.id)) { p.id = uid(); n++; } seen.add(p.id); } }
  return n;
}
/** Positionen ersetzen. Der Gesamtwert ist die Summe der Positionen. */
export function setDepotPositions(s, id, positions, date) {
  const d = need(s, id);
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  const list = positions.map(normPos).filter((p) => p.name || p.value);
  const seen = new Set(); for (const p of list) { if (seen.has(p.id)) p.id = uid(); seen.add(p.id); }   // nie zwei Positionen mit derselben ID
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
    positionen: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, isin: { type: 'STRING' }, anzahl: { type: 'NUMBER' }, wert: { type: 'NUMBER' }, waehrung: { type: 'STRING' } }, required: ['name', 'wert'] } }
  },
  required: ['positionen']
};
const CUR_RULES = `Währung pro Position: Lies sie aus der Zeile (Spalte «Währung»/«Whg», Zusatz wie «USD», «EUR», «CHF», «GBP», «Fr.», «$», «€») und gib sie als 3-stelligen Code in waehrung der Position an. Der Wert (wert) ist der Marktwert der ganzen Position in genau dieser Währung, nicht umgerechnet. Raten oder CHF annehmen ist verboten: Ist die Währung der Position nirgends lesbar, lass waehrung leer.`;
export const depotPrompt = () => `Du liest den Screenshot eines Wertschriften-Depots (E-Banking, Broker, Fonds) für eine Haushaltsbuch-App in der Schweiz.
Gib zurück:
- depot: Name des Depots, falls sichtbar, sonst leer.
- waehrung: Währung des Depots oder der Gesamtsumme, nur falls ausgewiesen, sonst leer.
- gesamtwert: Gesamtwert des Depots, falls ausgewiesen.
- positionen: pro Zeile ein Wertpapier: name (kurz, z. B. «Nestlé N»), isin (12-stellig, nur wenn sichtbar), anzahl (Stückzahl, falls sichtbar), wert (Marktwert der ganzen Position als Zahl, ohne Tausendertrennzeichen), waehrung.
${CUR_RULES}
Erfinde nichts. Lass Zeilen weg, die du nicht lesen kannst. Zeilen wie «Total» oder «Cash» nicht als Position, ausser Cash ist eine eigene Zeile mit Betrag.`;
export const depotTextPrompt = () => `Du liest eingefügten Text mit Wertschriften-Positionen (kopiert aus E-Banking, PDF oder Excel) für eine Haushaltsbuch-App in der Schweiz. Die Spalten können durcheinander sein.
Gib zurück: depot (Name, falls erkennbar), waehrung (nur falls für das ganze Depot ausgewiesen), gesamtwert (falls ausgewiesen), positionen: pro Wertpapier name (kurz), isin (12-stellig, nur falls vorhanden), anzahl (Stück, falls vorhanden), wert (Marktwert der ganzen Position als Zahl; Schweizer Zahlen wie 1'234.50 oder 1.234,50 richtig lesen), waehrung.
${CUR_RULES}
Erfinde nichts, lass unlesbare Zeilen und Summenzeilen («Total») weg.`;

/** Zahl aus Text: 1'234.50, 1.234,50, 1234,5, 1 234.50, auch mit Währung davor/danach. null wenn keine Zahl. */
export function parseNum(x) {
  let t = String(x == null ? '' : x).replace(/[\s'’ ]/g, '').replace(/[A-Za-z$€£]|Fr\./g, '');
  if (!/\d/.test(t)) return null;
  const neg = /^-|-$|^\(.*\)$/.test(t); t = t.replace(/[-()]/g, '');
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc >= 0) t = /,\d{3}$/.test(t) && (t.match(/,/g) || []).length > 1 ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (ld >= 0 && (t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return isFinite(n) ? (neg ? -n : n) : null;
}
const CURS = ['CHF', 'USD', 'EUR', 'GBP', 'GBX', 'JPY', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'HKD', 'CNY', 'SGD'];
const curIn = (x) => { const t = String(x || '').toUpperCase(); const m = t.match(/\b(CHF|USD|EUR|GBP|GBX|JPY|CAD|AUD|SEK|NOK|DKK|HKD|CNY|SGD)\b/); return m ? m[1] : (/^\s*(FR\.?|SFR\.?)\s*$/i.test(x) ? 'CHF' : /^\s*\$\s*$/.test(x) ? 'USD' : /^\s*€\s*$/.test(x) ? 'EUR' : ''); };
const HEAD = { name: /^(name|bezeichnung|titel|wertschrift|valor|position|security|description|instrument)/i, isin: /^isin/i, qty: /^(anzahl|stück|stueck|menge|quantity|qty|bestand|nominal)/i, value: /^(markt|wert|betrag|value|total|gegenwert|valuta)/i, cur: /^(währung|waehrung|whg|ccy|currency|cur\b|kurswährung)/i };
/**
 * Tabelle (Tabulator oder Semikolon, mit Kopfzeile) ohne KI lesen. Gibt {ok, r: {positionen}} im Format der KI-Antwort oder {ok:false}.
 * Nur wenn eine Kopfzeile mit Name und Wert erkannt wird und mindestens eine Zeile eine Zahl als Wert hat; sonst bleibt der KI-Weg.
 */
export function parseTable(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { ok: false };
  const sep = lines.slice(0, 5).every((l) => l.includes('\t')) ? '\t' : lines.slice(0, 5).every((l) => l.includes(';')) ? ';' : null;
  if (!sep) return { ok: false };
  const cells = (l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  const hi = lines.findIndex((l) => { const c = cells(l); return c.some((x) => HEAD.name.test(x)) && c.some((x) => HEAD.value.test(x)); });
  if (hi < 0) return { ok: false };
  const h = cells(lines[hi]), idx = {};
  for (const k of ['name', 'isin', 'qty', 'cur']) idx[k] = h.findIndex((x) => HEAD[k].test(x));
  const vi = h.findIndex((x, i) => HEAD.value.test(x) && i !== idx.name && i !== idx.qty);
  if (idx.name < 0 || vi < 0) return { ok: false };
  const positionen = [];
  for (const l of lines.slice(hi + 1)) {
    const c = cells(l); const name = c[idx.name] || ''; const v = parseNum(c[vi]);
    if (!name || v == null || /^(total|summe|gesamt)/i.test(name)) continue;
    const o = { name, wert: v };
    if (idx.isin >= 0 && c[idx.isin]) o.isin = c[idx.isin];
    if (idx.qty >= 0) { const q = parseNum(c[idx.qty]); if (q != null) o.anzahl = q; }
    const cu = (idx.cur >= 0 && curIn(c[idx.cur])) || curIn(c[vi]) || curIn(h[vi]);
    if (cu) o.waehrung = cu;
    positionen.push(o);
  }
  return positionen.length ? { ok: true, r: { positionen } } : { ok: false };
}
/** Vorsichtiger Hinweis aus der ISIN (nur CH/LI → CHF, US → USD). Immer unsicher: Fonds mit solcher ISIN können anders notieren. */
export function guessCurrency(isin) {
  const c = String(isin || '').trim().toUpperCase().slice(0, 2);
  return c === 'CH' || c === 'LI' ? 'CHF' : c === 'US' ? 'USD' : '';
}

/**
 * KI-Antwort in {name, positions, total, warnings} übersetzen (Rappen, in CHF).
 * Pro Position: cur (3-stellig), curSure (aus Text/Bild gelesen), check (Währung prüfen), nativeValue/nativeCur, wenn umgerechnet.
 * fx: {USD: CHF pro 1 USD, …} (EZB). Ohne Kurs bleibt der Wert in der Fremdwährung und die Zeile ist «Währung prüfen».
 */
export function mapDepotResult(r, fx = {}) {
  const warnings = [];
  const depCur = String((r && r.waehrung) || '').trim().toUpperCase();
  const positions = (r && Array.isArray(r.positionen) ? r.positionen : []).map((p) => {
    const own = String(p.waehrung || '').trim().toUpperCase();
    const isin = String(p.isin || '').trim();
    let cur = own || depCur, sure = !!cur, hint = '';
    if (!cur) { cur = guessCurrency(isin); hint = cur ? 'aus der ISIN geschätzt' : ''; sure = false; }
    let native = Math.round(Math.abs(Number(p.wert) || 0) * 100), value = native, note = '';
    const eff = cur === 'GBX' ? 'GBP' : cur, div = cur === 'GBX' ? 100 : 1;
    let check = !sure;
    if (!cur) note = 'Währung nicht erkennbar';
    else if (eff !== 'CHF') {
      if (fx[eff] > 0) { value = Math.round(native / div * fx[eff]); note = (native / 100).toFixed(2) + ' ' + cur + ' × ' + fx[eff].toFixed(4) + ' (EZB-Kurs)'; }
      else { check = true; note = 'Wechselkurs ' + cur + ' nicht verfügbar, Wert ist noch in ' + cur; }
    }
    if (hint) note = (note ? note + ' · ' : '') + hint;
    return { name: String(p.name || '').trim(), isin, qty: p.anzahl == null || !isFinite(Number(p.anzahl)) ? null : Number(p.anzahl), value, currency: cur, curSure: sure, check, nativeValue: eff !== 'CHF' && cur ? native : 0, note };
  }).filter((p) => p.name || p.value);
  const sum = positions.reduce((n, p) => n + p.value, 0);
  const total = r && r.gesamtwert ? Math.round(Math.abs(Number(r.gesamtwert)) * 100) : sum;
  const uncon = positions.filter((p) => p.currency && p.currency !== 'CHF' && p.currency !== 'GBX' && p.note.includes('nicht verfügbar'));
  if (depCur && depCur !== 'CHF' && uncon.length === positions.length && positions.length) warnings.push('Die Werte sind in ' + depCur + ', nicht in CHF, und der Wechselkurs fehlt. Bitte von Hand umrechnen.');
  const same = positions.length && positions.every((p) => p.currency === (depCur || positions[0].currency));
  const natSum = positions.reduce((n, p) => n + (p.nativeValue || p.value), 0);
  if (r && r.gesamtwert && same && Math.abs(natSum - total) > Math.max(100, total * 0.01)) warnings.push('Die Summe der Positionen (' + (natSum / 100).toFixed(2) + ') weicht vom Gesamtwert (' + (total / 100).toFixed(2) + ') ab. Bitte prüfen.');
  if (!positions.length) warnings.push('Keine Positionen erkannt.');
  return { name: String((r && r.depot) || '').trim(), positions, total: sum, warnings };
}
export { getAccount };
