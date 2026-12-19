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
 * Näherung der Kapitalbezugssteuer (Bund, Kanton und Gemeinde, Wohnsitz Mettmenstetten ZH) in % des Bezugs.
 * Stützpunkte Alleinstehend: 50'000 → 2 %, 200'000 → 4 %, 500'000 → 6,75 %, 1 Mio → 8,75 %, 2 Mio → 10 %; Verheiratete rund 20 % weniger. Nur eine Faustregel, keine Steuerberechnung.
 */
export function capitalTaxRate(amountRappen, civil = 'single') {
  const a = Math.max(0, Number(amountRappen) || 0) / 100;
  const pts = [[0, 0], [50000, 2], [200000, 4], [500000, 6.75], [1000000, 8.75], [2000000, 10]];
  let r = pts[pts.length - 1][1];
  for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; r = y0 + (y1 - y0) * (a - x0) / (x1 - x0); break; }
  if (civil === 'married') r *= 0.8;
  return Math.round(r * 100) / 100;
}

/**
 * Rechner «Was kann ich mir leisten?»: Eigenmittel (abgehakte Posten mit ihrem Betrag) plus Hypothek = möglicher Kaufpreis. Reine Rechnung.
 * Abgezogen werden von den Eigenmitteln: Kapitalsteuer auf Vorsorgegelder, Verkaufskosten und Notar Verkauf (nur wenn das Haus eingesetzt wird), Notar Kauf (immer), Umzug, Übergangsfinanzierung, Renovation. transferPct (Handänderungssteuer, % vom Preis) wird zusätzlich aus Eigenmitteln bezahlt.
 * sources: [{use, house?, taxPct? (überschreibt Kapitalsteuersatz), amount (Rappen), pension (Vorsorgegeld: PK, 3. Säule), deduct?, debt? (bestehende Hypothek, wird bei deduct abgezogen)}], mortgage (neue Hypothek, Rappen).
 * Gibt {own, hardOwn (ohne Vorsorgegelder), mortgage, price, ltv (% Belehnung), maxMortgage80, warnings}. Faustregeln der Banken: Hypothek höchstens 80 %, mindestens 10 % hartes Eigenkapital.
 */
export function houseCalc({ sources = [], mortgage = 0, income = 0, rate = 5, upkeepPct = 1, amortYears = 15, civil = 'single', transferPct = 0, maxRatio = 33, autoMortgage = false, saleCostPct = 0, notary = 0, notaryBuy = 0, move = 0, bridge = 0, renovation = 0 } = {}) {
  // Haus: mit «Hypothek abziehen» zählt Wert minus bestehende Hypothek (nicht unter 0)
  const net = (x) => Math.max(0, (x.amount || 0) - (x.deduct ? (x.debt || 0) : 0));
  const used = sources.filter((x) => x.use).map((x) => ({ ...x, gross: x.amount || 0, amount: net(x) })).filter((x) => x.amount > 0);
  // Kapitalsteuer auf Vorsorgebezüge (PK, 3. Säule): beide Bezüge im selben Jahr zusammengerechnet; taxPct (gesetzt) überschreibt den automatischen Satz
  const pensionSum = used.filter((x) => x.pension).reduce((n, x) => n + x.amount, 0);
  const autoRate = capitalTaxRate(pensionSum, civil);
  let taxes = 0;
  for (const x of used) {
    if (!x.pension) continue;
    const r = x.taxPct != null && x.taxPct !== '' && isFinite(Number(x.taxPct)) ? Math.max(0, Number(x.taxPct)) : autoRate;
    x.taxRate = r; x.tax = Math.round(x.amount * r / 100); taxes += x.tax;
  }
  // Haus verkauft: Maklerkosten (% vom Hauswert) und Notar; Grundstückgewinnsteuer entfällt (Ersatzbeschaffung)
  const houseUsed = used.filter((x) => x.house);
  const houseValue = houseUsed.reduce((n, x) => n + x.gross, 0);
  const saleCosts = houseUsed.length ? Math.round(houseValue * Math.max(0, Number(saleCostPct) || 0) / 100) : 0;
  const notaryCost = houseUsed.length ? Math.max(0, Math.round(notary || 0)) : 0;
  const notaryBuyCost = Math.max(0, Math.round(notaryBuy || 0));
  const extra = saleCosts + notaryCost + notaryBuyCost + Math.max(0, Math.round(move || 0)) + Math.max(0, Math.round(bridge || 0)) + Math.max(0, Math.round(renovation || 0));
  const grossOwn = used.reduce((x, y) => x + y.amount, 0);
  const own = Math.max(0, grossOwn - taxes - extra);
  const hardOwn = Math.max(0, used.filter((x) => !x.pension).reduce((a, x) => a + x.amount, 0) - extra);
  const n = Math.max(0, Number(transferPct) || 0) / 100;
  // Mögliche Hypothek aus dem Lohn: grösste Hypothek, bei der die Tragbarkeit (Zins, Unterhalt, Amortisation) die Grenze maxRatio % des Einkommens nicht übersteigt
  const burden = (hyp) => { const pr = (own + hyp) / (1 + n); return hyp * (Number(rate) || 0) / 100 + pr * (Number(upkeepPct) || 0) / 100 + Math.max(0, hyp - pr * 2 / 3) / Math.max(1, Number(amortYears) || 15); };
  let maxByIncome = null;
  if (income > 0 && maxRatio > 0) {
    const limit = income * maxRatio / 100;
    let lo = 0, hi = income * 100;
    if (burden(0) > limit) hi = 0;
    else for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (burden(mid) <= limit) lo = mid; else hi = mid; }
    maxByIncome = hi === 0 ? 0 : Math.floor(lo / 100) * 100;
  }
  const m = Math.max(0, Math.round(autoMortgage && maxByIncome != null ? maxByIncome : (mortgage || 0)));
  // Handänderungssteuer (% vom Preis) zahlst du aus Eigenmitteln, sie wird nicht finanziert: Eigenmittel + Hypothek = Preis × (1 + n). Notar Kauf ist schon bei den Eigenmitteln abgezogen.
  const total = own + m, price = Math.round(total / (1 + n)), costs = total - price;
  const ltv = price > 0 ? m / price * 100 : 0;
  const warnings = [];
  if (price > 0 && ltv > 80.0001) warnings.push('Die Belehnung liegt bei ' + ltv.toFixed(1) + ' %. Banken geben üblicherweise höchstens 80 % des Kaufpreises als Hypothek.');
  if (price > 0 && hardOwn - costs < price * 0.1 - 0.5) warnings.push('Mindestens 10 % des Kaufpreises sollten nicht aus Pensionskasse oder 3. Säule stammen (übliche Bankregel, nach Abzug der Nebenkosten). Hier sind es ' + (Math.max(0, hardOwn - costs) / price * 100).toFixed(1) + ' %.');
  if (price > 0 && own - costs < 0) warnings.push('Die Eigenmittel decken die Handänderungssteuer nicht.');
  // Tragbarkeit (Faustregel der Banken): kalkulatorischer Zins auf die Hypothek, Unterhalt in % vom Preis, Amortisation auf 2/3 des Preises
  // in amortYears Jahren; die jährlichen Kosten sollen höchstens ein Drittel des Bruttoeinkommens sein.
  let afford = null;
  if (price > 0 && income > 0) {
    const interest = m * (Number(rate) || 0) / 100, upkeep = price * (Number(upkeepPct) || 0) / 100;
    const amort = Math.max(0, m - price * 2 / 3) / Math.max(1, Number(amortYears) || 15);
    const yearly = Math.round(interest + upkeep + amort);
    const ratio = yearly / income * 100;
    afford = { interest: Math.round(interest), upkeep: Math.round(upkeep), amort: Math.round(amort), yearly, monthly: Math.round(yearly / 12), ratio, ok: ratio <= maxRatio + 0.34, neededIncome: Math.round(yearly * 3) };
    if (!afford.ok) warnings.push('Die Tragbarkeit liegt bei ' + ratio.toFixed(1) + ' % des Einkommens. Banken verlangen meist höchstens ' + maxRatio + ' %.');
  }
  return { own, grossOwn, taxes, taxRate: autoRate, taxes_by: used.filter((x) => x.pension).map((x) => ({ amount: x.amount, rate: x.taxRate, tax: x.tax })), saleCosts, notary: notaryCost, notaryBuy: notaryBuyCost, extra, hardOwn, mortgage: m, price, costs, total, ltv, maxMortgage80: Math.round(own * 0.8 / (0.2 + n)), maxByIncome, afford, warnings };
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
