// Vermögensübersicht: Posten ausserhalb des Budgets (Haus, PK, 3. Säule, Hypothek, Schulden) zusammen mit Konten und Depots.
// state.assets = [{id, kind, name, institution?, value (Rappen, immer positiv), note?, rate? (% p. a.), dueDate?, closed, history: [{date, value}]}]
// Reines JavaScript, läuft auch in Node. Zusätzliches Feld: ältere Geräte behalten es beim Abgleich unverändert.
import { uid, accountBalance } from './model.js';
import { depotValueAt, depotValue } from './depots.js';
import { lastDayOfMonth } from './format.js';

export const KINDS = {
  house: { label: 'Haus / Immobilie', side: 'asset' },
  pension: { label: 'Pensionskasse (PK)', side: 'asset' },
  pillar3a: { label: '3. Säule', side: 'asset' },
  other: { label: 'Weiteres Vermögen', side: 'asset' },
  mortgage: { label: 'Hypothek', side: 'debt' },
  debt: { label: 'Andere Schulden', side: 'debt' }
};
export const isDebt = (kind) => (KINDS[kind] || {}).side === 'debt';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (x) => String(x == null ? '' : x).trim();
export const getItem = (s, id) => (s.assets || []).find((a) => a.id === id);
function need(s, id) { const a = getItem(s, id); if (!a) throw new Error('Posten nicht gefunden.'); return a; }
function note(a, date, value) {
  a.history = (a.history || []).filter((h) => h.date !== date);
  a.history.push({ date, value });
  a.history.sort((x, y) => (x.date < y.date ? -1 : 1));
}
function apply(a, f) {
  if ('name' in f) { const n = clean(f.name); if (!n) throw new Error('Bitte einen Namen eingeben.'); a.name = n; }
  if ('institution' in f) { const v = clean(f.institution); if (v) a.institution = v; else delete a.institution; }
  if ('note' in f) { const v = clean(f.note); if (v) a.note = v; else delete a.note; }
  if ('rate' in f) { const r = f.rate === '' || f.rate == null ? null : Number(f.rate); if (r != null && (!isFinite(r) || r < 0 || r > 100)) throw new Error('Ungültiger Zinssatz.'); if (r != null) a.rate = r; else delete a.rate; }
  if ('dueDate' in f) { const d = clean(f.dueDate); if (d && !DATE_RE.test(d)) throw new Error('Ungültiges Fälligkeitsdatum.'); if (d) a.dueDate = d; else delete a.dueDate; }
  if ('closed' in f) a.closed = !!f.closed;
}
export function addItem(s, { kind, name, value = 0, date, ...rest }) {
  if (!KINDS[kind]) throw new Error('Unbekannte Art.');
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  if (!Number.isInteger(value) || value < 0) throw new Error('Ungültiger Wert.');
  if (!s.assets) s.assets = [];
  const a = { id: uid(), kind, name: '', value, closed: false, history: [] };
  apply(a, { name, ...rest });
  note(a, date, value);
  s.assets.push(a);
  return a;
}
export function updateItem(s, id, patch) { const a = need(s, id); apply(a, patch); return a; }
export function deleteItem(s, id) { need(s, id); s.assets = s.assets.filter((a) => a.id !== id); }
export function setItemValue(s, id, value, date) {
  const a = need(s, id);
  if (!Number.isInteger(value) || value < 0) throw new Error('Ungültiger Wert.');
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  a.value = value; note(a, date, value);
  return a;
}
export function itemValueAt(a, date) {
  let v = 0;
  for (const h of a.history || []) if (h.date <= date) v = h.value; else break;
  return v;
}

/** Übersicht heute: Aktiven (Konten, Depots, Posten), Passiven, Nettovermögen. Konten mit negativem Saldo zählen als Passiv. */
export function wealthOverview(s, today) {
  const open = (s.assets || []).filter((a) => !a.closed);
  const acc = s.accounts.filter((a) => !a.closed).reduce((n, a) => n + accountBalance(s, a.id, today), 0);
  const dep = (s.depots || []).filter((d) => !d.closed).reduce((n, d) => n + depotValue(d), 0);
  const byKind = (side) => Object.keys(KINDS).filter((k) => KINDS[k].side === side).map((k) => ({ kind: k, label: KINDS[k].label, items: open.filter((a) => a.kind === k), value: open.filter((a) => a.kind === k).reduce((n, a) => n + a.value, 0) })).filter((g) => g.items.length);
  const assetGroups = byKind('asset'), debtGroups = byKind('debt');
  const assets = acc + dep + assetGroups.reduce((n, g) => n + g.value, 0);
  const debts = debtGroups.reduce((n, g) => n + g.value, 0);
  return { accounts: acc, depots: dep, assetGroups, debtGroups, assets, debts, net: assets - debts };
}

/** Monatsende-Verlauf: Aktiven, Passiven, Netto. */
export function wealthSeries(s, months) {
  return months.map((month) => {
    const end = lastDayOfMonth(month);
    let assets = s.accounts.reduce((n, a) => n + accountBalance(s, a.id, end), 0) + (s.depots || []).reduce((n, d) => n + depotValueAt(d, end), 0);
    let debts = 0;
    for (const a of s.assets || []) { const v = itemValueAt(a, end); if (isDebt(a.kind)) debts += v; else assets += v; }
    return { month, assets, debts, net: assets - debts };
  });
}

// ---------------------------------------------------------------- Ausweis per KI einlesen (PK, 3a, Hypothek)
export const ITEM_SCHEMA = {
  type: 'OBJECT',
  properties: { art: { type: 'STRING', enum: ['pk', 'saeule3a', 'hypothek', 'haus', 'schuld', 'anderes'] }, name: { type: 'STRING' }, institution: { type: 'STRING' }, wert: { type: 'NUMBER' }, datum: { type: 'STRING' }, zinssatz: { type: 'NUMBER' }, faellig: { type: 'STRING' } },
  required: ['wert']
};
export const itemPrompt = () => `Du liest ein Dokument oder einen Screenshot für eine Haushaltsbuch-App in der Schweiz (CHF): Vorsorgeausweis der Pensionskasse, 3.-Säule-Konto, Hypothekarvertrag oder Schätzung eines Hauses.
Gib zurück:
- art: pk, saeule3a, hypothek, haus, schuld oder anderes.
- name: kurzer Name (z. B. «PK Muster AG», «Hypothek Tranche 1»).
- institution: Pensionskasse oder Bank.
- wert: der massgebende aktuelle Betrag in CHF als Zahl: bei der PK das Altersguthaben bzw. die Austrittsleistung (Freizügigkeitsleistung), bei der Hypothek die aktuelle Restschuld, beim Haus der Schätzwert.
- datum: Stichtag des Betrags als YYYY-MM-DD, falls sichtbar.
- zinssatz: Zinssatz in Prozent (nur Hypothek, falls sichtbar).
- faellig: Fälligkeit der Hypothek als YYYY-MM-DD, falls sichtbar.
Erfinde nichts, lass Unbekanntes weg.`;
const ART = { pk: 'pension', saeule3a: 'pillar3a', hypothek: 'mortgage', haus: 'house', schuld: 'debt', anderes: 'other' };
export function mapItemResult(r) {
  const val = Math.round(Math.abs(Number(r && r.wert) || 0) * 100);
  const d = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(clean(x)) ? clean(x) : '');
  return { kind: ART[r && r.art] || '', name: clean(r && r.name), institution: clean(r && r.institution), value: val, date: d(r && r.datum), rate: r && r.zinssatz != null && isFinite(Number(r.zinssatz)) ? Number(r.zinssatz) : '', dueDate: d(r && r.faellig) };
}

/**
 * Rechner «Was kann ich mir leisten?»: Eigenmittel (abgehakte Posten mit ihrem Betrag) plus Hypothek = möglicher Kaufpreis. Reine Rechnung.
 * sources: [{use, amount (Rappen), pension (Vorsorgegeld: PK, 3. Säule), deduct?, debt? (bestehende Hypothek, wird bei deduct abgezogen)}], mortgage (neue Hypothek, Rappen).
 * Gibt {own, hardOwn (ohne Vorsorgegelder), mortgage, price, ltv (% Belehnung), maxMortgage80, warnings}. Faustregeln der Banken: Hypothek höchstens 80 %, mindestens 10 % hartes Eigenkapital.
 */
export function houseCalc({ sources = [], mortgage = 0, costPct = 0, income = 0, rate = 5, upkeepPct = 1, amortYears = 15 } = {}) {
  // Haus: mit «Hypothek abziehen» zählt Wert minus bestehende Hypothek (nicht unter 0)
  const net = (x) => Math.max(0, (x.amount || 0) - (x.deduct ? (x.debt || 0) : 0));
  const used = sources.filter((x) => x.use).map((x) => ({ ...x, amount: net(x) })).filter((x) => x.amount > 0);
  const own = used.reduce((n, x) => n + x.amount, 0);
  const hardOwn = used.filter((x) => !x.pension).reduce((n, x) => n + x.amount, 0);
  const m = Math.max(0, Math.round(mortgage || 0));
  const n = Math.max(0, Number(costPct) || 0) / 100;
  // Kaufnebenkosten (Notar, Grundbuch, Handänderungssteuer) zahlst du aus Eigenmitteln, sie werden nicht finanziert: Eigenmittel + Hypothek = Preis × (1 + n)
  const total = own + m, price = Math.round(total / (1 + n)), costs = total - price;
  const ltv = price > 0 ? m / price * 100 : 0;
  const warnings = [];
  if (price > 0 && ltv > 80.0001) warnings.push('Die Belehnung liegt bei ' + ltv.toFixed(1) + ' %. Banken geben üblicherweise höchstens 80 % des Kaufpreises als Hypothek.');
  if (price > 0 && hardOwn - costs < price * 0.1 - 0.5) warnings.push('Mindestens 10 % des Kaufpreises sollten nicht aus Pensionskasse oder 3. Säule stammen (übliche Bankregel, nach Abzug der Nebenkosten). Hier sind es ' + (Math.max(0, hardOwn - costs) / price * 100).toFixed(1) + ' %.');
  if (price > 0 && own - costs < 0) warnings.push('Die Eigenmittel decken die Kaufnebenkosten nicht.');
  // Tragbarkeit (Faustregel der Banken): kalkulatorischer Zins auf die Hypothek, Unterhalt in % vom Preis, Amortisation auf 2/3 des Preises
  // in amortYears Jahren; die jährlichen Kosten sollen höchstens ein Drittel des Bruttoeinkommens sein.
  let afford = null;
  if (price > 0 && income > 0) {
    const interest = m * (Number(rate) || 0) / 100, upkeep = price * (Number(upkeepPct) || 0) / 100;
    const amort = Math.max(0, m - price * 2 / 3) / Math.max(1, Number(amortYears) || 15);
    const yearly = Math.round(interest + upkeep + amort);
    const ratio = yearly / income * 100;
    afford = { interest: Math.round(interest), upkeep: Math.round(upkeep), amort: Math.round(amort), yearly, monthly: Math.round(yearly / 12), ratio, ok: ratio <= 33.34, neededIncome: Math.round(yearly * 3) };
    if (!afford.ok) warnings.push('Die Tragbarkeit liegt bei ' + ratio.toFixed(1) + ' % des Einkommens. Banken verlangen meist höchstens ein Drittel (33 %).');
  }
  return { own, hardOwn, mortgage: m, price, costs, total, ltv, maxMortgage80: Math.round(own * 0.8 / (0.2 + n)), afford, warnings };
}

/** Zielbetrag gegen vorhandene Eigenmittel (beides Rappen): {missing: noch nötig, over: schon darüber, state: 'none'|'short'|'reached'|'over'}. Ohne Ziel (0) gibt es keine Aussage. */
export function targetGap(own, target) {
  const o = Math.max(0, Math.round(own || 0)), t = Math.max(0, Math.round(target || 0));
  if (!t) return { missing: 0, over: 0, state: 'none' };
  if (o < t) return { missing: t - o, over: 0, state: 'short' };
  return { missing: 0, over: o - t, state: o === t ? 'reached' : 'over' };
}

/** Hauspreis und Eigenmittel-Anteil (%, Rappen): nötige Eigenmittel = Preis × Anteil. */
export const requiredOwn = (price, sharePct) => Math.round(Math.max(0, price || 0) * Math.max(0, Number(sharePct) || 0) / 100);
/** Möglicher Hauspreis aus den vorhandenen Eigenmitteln: Eigenmittel / Anteil. 0 ohne Anteil. */
export const priceFromOwn = (own, sharePct) => { const x = Number(sharePct) || 0; return x > 0 ? Math.round(Math.max(0, own || 0) * 100 / x) : 0; };
