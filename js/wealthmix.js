// Zusammensetzung des Vermögens für die Diagramme (rein, läuft auch in Node).
// composition: Stücke (Konten, Depots, Haus, PK, 3. Säule, Weiteres) mit den Posten dahinter; Hypothek und Schulden getrennt.
import { accountBalance } from './model.js';
import { depotValue, groupPositions } from './depots.js';
import { KINDS, isDebt } from './wealth.js';

export function composition(s, today) {
  const slices = [], debts = [];
  const accs = s.accounts.filter((a) => !a.closed).map((a) => ({ name: a.name, value: accountBalance(s, a.id, today), note: a.onBudget ? 'im Budget' : 'ausserhalb Budget' }));
  const accPos = accs.filter((x) => x.value > 0), accNeg = accs.filter((x) => x.value < 0);
  const accTotal = accPos.reduce((n, x) => n + x.value, 0);
  if (accTotal > 0) slices.push({ key: 'accounts', label: 'Konten', value: accTotal, items: accPos });
  const deps = (s.depots || []).filter((d) => !d.closed).map((d) => ({ name: d.name, value: depotValue(d), note: d.bank || '' })).filter((x) => x.value > 0);
  const depTotal = deps.reduce((n, x) => n + x.value, 0);
  if (depTotal > 0) slices.push({ key: 'depots', label: 'Depots', value: depTotal, items: deps });
  for (const kind of Object.keys(KINDS)) {
    const items = (s.assets || []).filter((a) => !a.closed && a.kind === kind && a.value > 0).map((a) => ({ name: a.name, value: a.value, note: a.institution || '' }));
    const value = items.reduce((n, x) => n + x.value, 0);
    if (!value) continue;
    if (isDebt(kind)) debts.push({ key: kind, label: KINDS[kind].label, value, items });
    else slices.push({ key: kind, label: KINDS[kind].label, value, items });
  }
  if (accNeg.length) debts.push({ key: 'overdrawn', label: 'Konten im Minus', value: accNeg.reduce((n, x) => n - x.value, 0), items: accNeg.map((x) => ({ ...x, value: -x.value })) });
  const total = slices.reduce((n, x) => n + x.value, 0), debtTotal = debts.reduce((n, x) => n + x.value, 0);
  const share = (x) => ({ ...x, share: total ? x.value / total : 0 });
  return { slices: slices.sort((a, b) => b.value - a.value).map(share), debts, total, debtTotal, net: total - debtTotal };
}

/** Aufteilung der Depots: by = 'class' | 'currency' | 'depot' | 'group'. Gleiche Form wie composition().slices. */
export function depotMix(s, by) {
  const g = groupPositions(s, by);
  return { total: g.total, slices: g.groups.filter((x) => x.value > 0).map((x) => ({ key: x.key, label: x.label, value: x.value, share: x.share, items: x.items.map((p) => ({ name: p.name, value: p.value, note: by === 'depot' ? '' : p.depotName })) })) };
}

/** Gibt es genug Stände für einen Verlauf? (mindestens zwei verschiedene Monatswerte) */
export const hasHistory = (series) => new Set(series.map((p) => p.net)).size >= 2;
