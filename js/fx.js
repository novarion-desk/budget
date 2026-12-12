// Wechselkurse: EZB-Referenzkurse über Frankfurter (api.frankfurter.dev), ohne Schlüssel. Nur zur Umrechnung in CHF.
// Das Abrufen ist ein einfacher Aufruf ohne persönliche Daten (nur Währungscodes). Reine Teile sind testbar.
const URL_BASE = 'https://api.frankfurter.dev/v1/latest';
let cache = { at: 0, key: '', data: null };

/** CHF pro 1 Einheit der Währung, aus der Antwort von base=CHF (rates: {USD: 1.16} = 1 CHF in USD). */
export function chfPerUnit(rates) {
  const out = { CHF: 1 };
  for (const [cur, r] of Object.entries(rates || {})) if (Number(r) > 0) out[cur] = 1 / Number(r);
  return out;
}
/** Holt {rates: {USD: CHF pro USD, …}, date} für die Währungen. Wirft bei Fehler. */
export async function fetchFx(currencies) {
  const cur = [...new Set(currencies.map((c) => String(c).toUpperCase()).filter((c) => c && c !== 'CHF'))].sort();
  if (!cur.length) return { rates: { CHF: 1 }, date: '' };
  const key = cur.join(',');
  if (cache.data && cache.key === key && Date.now() - cache.at < 600000) return cache.data;
  let r;
  try { r = await fetch(`${URL_BASE}?base=CHF&symbols=${encodeURIComponent(key)}`); } catch { throw new Error('Wechselkurse nicht erreichbar (offline?).'); }
  if (!r.ok) throw new Error('Wechselkurse nicht erreichbar (' + r.status + ').');
  const j = await r.json();
  const data = { rates: chfPerUnit(j.rates), date: j.date || '' };
  cache = { at: Date.now(), key, data };
  return data;
}
