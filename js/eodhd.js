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
let workerFromState = () => '';
/** Die Worker-Adresse liegt auch im Haushalt-Stand (settings.eodWorker), damit sie auf allen Geräten gilt. Der Schlüssel nie. */
export const useWorkerProvider = (fn) => { workerFromState = typeof fn === 'function' ? fn : () => ''; };
export const getWorker = () => String(workerFromState() || '').trim() || (ls() && ls().getItem(K_WORKER)) || '';
const normWorker = (u) => {
  const v = String(u || '').trim().replace(/\/+$/, '');
  if (v && !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(v)) throw new Error('Die Worker-Adresse muss mit https:// beginnen.');
  return v;
};
export function setWorker(u) {
  const v = normWorker(u);
  const l = ls(); if (!l) return;
  if (!v) l.removeItem(K_WORKER); else l.setItem(K_WORKER, v);
}
/** Adresse (nie den Schlüssel) in den Haushalt-Stand schreiben, damit sie mit synchronisiert wird. `store` hat mutate(fn). */
export function saveSharedWorker(u, store) {
  const v = normWorker(u);
  store.mutate((st) => { st.settings = st.settings || {}; if (v) st.settings.eodWorker = v; else delete st.settings.eodWorker; });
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
  if (r.status === 404) {
    if (worker) { let t = ''; try { t = await r.text(); } catch { /* egal */ } if (/Pfad nicht erlaubt/.test(t)) throw new Error('Dein Worker ist veraltet und erlaubt diese Suche nicht. Bitte den neuen Code aus worker/eodhd-proxy.js im Cloudflare-Worker einfügen und «Deploy» drücken.'); }
    const e = new Error('EODHD kennt das nicht.'); e.notFound = true; throw e;
  }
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
const strip = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Suchbegriff aus dem Positionsnamen: Steht ein Klammertext da (z. B. «World (Vanguard FTSE All-World Dis)»), gilt der, ohne Ausschüttungs-Kürzel. */
export function cleanQuery(name) {
  let q = String(name || '');
  const m = q.match(/\(([^)]{4,})\)/);
  if (m) q = m[1];
  q = q.replace(/\b(dis|acc|dist|distributing|accumulating|ucits|etf|usd|chf|eur)\b/gi, ' ').replace(/[^\p{L}\p{N}\s.&-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return q.slice(0, 60);
}
/**
 * Treffer der Namenssuche ordnen: Währung der Position, SIX (Börse «SW»), Haupthandelsplatz und Namensübereinstimmung zählen.
 * Gibt [{ticker, name, exchange, cur, isin, type, score}] (beste zuerst, höchstens 6) und `sure` (erster Treffer enthält alle Wörter des Suchbegriffs mit mindestens 3 Buchstaben).
 */
export function rankHits(results, query, wantCur = '') {
  const cur = String(wantCur || '').toUpperCase();
  const words = strip(cleanQuery(query)).split(/\s+/).filter((w) => w.length >= 3);
  const list = (Array.isArray(results) ? results : []).filter((x) => x && x.Code && x.Exchange && x.Type !== 'Index' && x.Type !== 'Bond');
  const hits = list.map((x) => {
    const nm = strip(x.Name), c = String(x.Currency || '').toUpperCase();
    const overlap = words.filter((w) => nm.includes(w)).length;
    const score = (cur && c === cur ? 6 : 0) + (x.Exchange === 'SW' ? ((!cur || cur === 'CHF') ? 4 : 1) : 0) + (x.isPrimary ? 2 : 0) + overlap * 3;
    return { ticker: x.Code + '.' + x.Exchange, name: x.Name || '', exchange: x.Exchange, cur: c, isin: String(x.ISIN || '').toUpperCase(), type: x.Type || '', score, allWords: words.length > 0 && overlap === words.length };
  }).sort((a, b) => b.score - a.score).slice(0, 6);
  return { hits, sure: !!(hits[0] && hits[0].allWords) };
}
/** Eine Position ohne ISIN über den Namen suchen (kostet 1 Abruf). */
export async function searchByName(name, wantCur = '') {
  const q = cleanQuery(name);
  if (q.length < 3) return { hits: [], sure: false, query: q };
  const r = rankHits(await call('/search/' + encodeURIComponent(q), { limit: 15 }), name, wantCur);
  return { ...r, query: q };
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
export async function fetchPrices(positions, { maxCalls = 300, today = new Date().toISOString().slice(0, 10), onProgress = () => {} } = {}) {
  const todo = positions.filter((p) => p.isin || p.eodTicker).sort((a, b) => String(a.priceDate || '').localeCompare(String(b.priceDate || '')));
  const kurse = [], tickers = {}, notes = {}, skipped = [];
  let calls = 0, stopped = '';
  for (const p of todo) {
    const need = p.eodTicker ? 1 : 2;
    if (stopped || calls + need > maxCalls) { skipped.push(p.id); continue; }
    onProgress(p, calls);
    try {
      let ticker = p.eodTicker, cur = p.matchCur || '', sure = true;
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
      kurse.push({ id: p.id, kurs: c.close, waehrung: cur || p.currency || '', datum: c.date, quelle: 'EODHD ' + ticker, ticker, isin: p.matchIsin || '', sicher: sure && !!(cur || p.currency) });
    } catch (e) {
      if (e.limit) { stopped = e.message; skipped.push(p.id); continue; }
      if (e.notFound) { notes[p.id] = 'EODHD kennt «' + (p.eodTicker || p.isin) + '» nicht.'; continue; }
      throw e;
    }
  }
  return { json: { kurse }, tickers, notes, calls, skipped, stopped, noIsin: positions.filter((p) => !p.isin && !p.eodTicker).map((p) => p.id) };
}
