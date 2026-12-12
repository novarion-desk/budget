// Kurse über EODHD (eodhd.com): ISIN → Ticker (Suche) und letzter Schlusskurs (End-of-Day). Eigener Schlüssel, nur im localStorage dieses Geräts,
// nie im Datenstand, in Sicherungen oder im Abgleich. Gesendet werden nur ISIN beziehungsweise Ticker, nie Anzahl oder Werte.
// Gratis-Plan: 20 Abrufe pro Tag (Suche 1, Kurs 1, ein unbekannter Ticker kostet auch 1). Mit gemerktem Ticker kostet eine Position 1 Abruf.
const K_KEY = 'budget.eodhd.key';
const BASE = 'https://eodhd.com/api';
const K_WORKER = 'budget.eodhd.worker';
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export const getKey = () => (ls() && ls().getItem(K_KEY)) || '';
export const hasKey = () => !!getKey();
export function setKey(k) { const l = ls(); if (!l) return; if (k && k.trim()) l.setItem(K_KEY, k.trim()); else l.removeItem(K_KEY); }

/** Adresse des Vermittlers (Cloudflare-Worker, siehe worker/). Leer = direkt zu eodhd.com (der Browser blockiert das meist: CORS). */
export const getWorker = () => (ls() && ls().getItem(K_WORKER)) || '';
export function setWorker(u) {
  const l = ls(); if (!l) return;
  const v = String(u || '').trim().replace(/\/+$/, '');
  if (!v) { l.removeItem(K_WORKER); return; }
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(v)) throw new Error('Die Worker-Adresse muss mit https:// beginnen.');
  l.setItem(K_WORKER, v);
}

async function call(path, params = {}) {
  const key = getKey(); if (!key) throw new Error('Kein EODHD-Schlüssel gespeichert.');
  const worker = getWorker();
  const qs = new URLSearchParams(worker ? { ...params, fmt: 'json' } : { ...params, api_token: key, fmt: 'json' });
  let r;
  try { r = worker ? await fetch(worker + path + '?' + qs.toString(), { headers: { 'x-eod-key': key } }) : await fetch(BASE + path + '?' + qs.toString()); }
  catch { throw new Error(worker ? 'Der Vermittler (Worker) ist nicht erreichbar. Bitte die Adresse prüfen.' : 'EODHD nicht erreichbar (offline, oder der Browser blockiert den Abruf). Dann hilft ein Vermittler: Einstellungen → Aktienkurse → Worker-Adresse.'); }
  if (r.status === 402) { const e = new Error('Das Tageslimit von EODHD ist aufgebraucht (Gratis: 20 Abrufe pro Tag, Neustart um Mitternacht GMT).'); e.limit = true; throw e; }
  if (r.status === 401 || r.status === 403) throw new Error('EODHD lehnt den Schlüssel ab. Bitte prüfen.');
  if (r.status === 429) { const e = new Error('EODHD: zu viele Anfragen, bitte kurz warten.'); e.limit = true; throw e; }
  if (r.status === 404) { const e = new Error('EODHD kennt das nicht.'); e.notFound = true; throw e; }
  if (!r.ok) throw new Error('EODHD-Fehler ' + r.status + '.');
  try { return await r.json(); } catch { throw new Error('Die Antwort von EODHD war nicht lesbar.'); }
}

/** Verbrauch heute (kostet nichts): {used, limit, remaining}. Zählt nur, wenn das Datum von heute (GMT) ist. */
export async function usage(todayGmt = new Date().toISOString().slice(0, 10)) {
  const j = await call('/user');
  const limit = Number(j.dailyRateLimit) || 20;
  const used = String(j.apiRequestsDate || '').slice(0, 10) === todayGmt ? Number(j.apiRequests) || 0 : 0;
  return { used, limit, remaining: Math.max(0, limit - used + (Number(j.extraLimit) || 0)), email: j.email || '' };
}

/** Besten Treffer der Suche wählen: bevorzugt die Währung der Position, dann Haupthandelsplatz. Gibt {ticker, cur, name, sure} oder null. */
export function pickListing(results, wantCur = '') {
  const list = (Array.isArray(results) ? results : []).filter((x) => x && x.Code && x.Exchange && x.Type !== 'Index');
  if (!list.length) return null;
  const cur = String(wantCur || '').toUpperCase();
  const score = (x) => (cur && String(x.Currency || '').toUpperCase() === cur ? 4 : 0) + (x.isPrimary ? 2 : 0) + (x.Exchange === 'US' ? 0 : 0);
  const best = [...list].sort((a, b) => score(b) - score(a))[0];
  const curs = new Set(list.map((x) => String(x.Currency || '').toUpperCase()));
  return { ticker: best.Code + '.' + best.Exchange, cur: String(best.Currency || '').toUpperCase(), name: best.Name || '', sure: list.length === 1 || !!cur && String(best.Currency || '').toUpperCase() === cur || (curs.size === 1) };
}
/** Letzte Zeile mit Schlusskurs (neueste zuerst oder beliebig): {date, close} oder null. */
export function pickClose(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.date && Number(r.close) > 0).sort((a, b) => (a.date < b.date ? 1 : -1));
  return list[0] ? { date: list[0].date, close: Number(list[0].close) } : null;
}
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Kurse holen für Positionen mit ISIN. Älteste Kurse zuerst, höchstens `maxCalls` Abrufe (Suche und Kurs zählen je 1).
 * Gibt {json: {kurse:[{id,kurs,waehrung,datum,quelle,sicher}]} (Format wie die KI-Antwort), tickers: {posId: ticker}, notes: {posId: Text}, calls, skipped: [posId]}.
 */
export async function fetchPrices(positions, { maxCalls = 15, today = new Date().toISOString().slice(0, 10), onProgress = () => {} } = {}) {
  const todo = positions.filter((p) => p.isin).sort((a, b) => String(a.priceDate || '').localeCompare(String(b.priceDate || '')));
  const kurse = [], tickers = {}, notes = {}, skipped = [];
  let calls = 0, stopped = '';
  for (const p of todo) {
    const need = p.eodTicker ? 1 : 2;
    if (stopped || calls + need > maxCalls) { skipped.push(p.id); continue; }
    onProgress(p, calls);
    try {
      let ticker = p.eodTicker, cur = '', sure = true;
      if (!ticker) {
        calls++;
        const hit = pickListing(await call('/search/' + encodeURIComponent(p.isin), { limit: 10 }), p.currency);
        if (!hit) { notes[p.id] = 'EODHD findet die ISIN nicht.'; continue; }
        ticker = hit.ticker; cur = hit.cur; sure = hit.sure; tickers[p.id] = ticker;
      }
      calls++;
      const rows = await call('/eod/' + ticker, { from: addDays(today, -10), to: today, order: 'd', period: 'd' });
      const c = pickClose(rows);
      if (!c) { notes[p.id] = 'EODHD liefert keinen Kurs für ' + ticker + '.'; continue; }
      kurse.push({ id: p.id, kurs: c.close, waehrung: cur || p.currency || '', datum: c.date, quelle: 'EODHD ' + ticker, ticker, sicher: sure && !!(cur || p.currency) });
    } catch (e) {
      if (e.limit) { stopped = e.message; skipped.push(p.id); continue; }
      if (e.notFound) { notes[p.id] = 'EODHD kennt «' + (p.eodTicker || p.isin) + '» nicht.'; continue; }
      throw e;
    }
  }
  return { json: { kurse }, tickers, notes, calls, skipped, stopped, noIsin: positions.filter((p) => !p.isin).map((p) => p.id) };
}
