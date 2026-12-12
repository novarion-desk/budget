// Prüfung des EODHD-Vermittlers (worker/eodhd-proxy.js) und der Worker-Adresse in js/eodhd.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../worker/eodhd-proxy.js';

const ORIGIN = 'https://novarion-desk.github.io';
const mk = (path, { origin = ORIGIN, key = 'abcdef123456', method = 'GET' } = {}) => new Request('https://w.example.workers.dev' + path, { method, headers: { ...(origin ? { origin } : {}), ...(key ? { 'x-eod-key': key } : {}) } });
const okFetch = (log) => async (url) => { log.push(url); return new Response('[{"date":"2026-12-11","close":10}]', { status: 200, headers: { 'content-type': 'application/json' } }); };

test('Worker: erlaubter Abruf wird mit Schlüssel weitergeleitet, nur erlaubte Parameter', async () => {
  const log = [];
  const r = await handle(mk('/eod/VWRL.SW?from=2026-12-01&to=2026-12-12&order=d&evil=1&api_token=fremd'), {}, okFetch(log));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  const u = new URL(log[0]);
  assert.equal(u.origin + u.pathname, 'https://eodhd.com/api/eod/VWRL.SW');
  assert.equal(u.searchParams.get('api_token'), 'abcdef123456');
  assert.equal(u.searchParams.get('evil'), null); assert.equal(u.searchParams.get('from'), '2026-12-01');
  assert.match(await r.text(), /close/);
});

test('Worker: fremde Herkunft, falscher Pfad, falsche Methode, fehlender Schlüssel werden abgewiesen', async () => {
  const log = [];
  const f = okFetch(log);
  assert.equal((await handle(mk('/eod/X.US', { origin: 'https://boese.example' }), {}, f)).status, 403);
  assert.equal((await handle(mk('/eod/X.US', { origin: '' }), {}, f)).status, 403);
  assert.equal((await handle(mk('/exchanges-list'), {}, f)).status, 404);
  assert.equal((await handle(mk('/eod/../user/delete'), {}, f)).status, 404);
  assert.equal((await handle(mk('/user', { method: 'POST' }), {}, f)).status, 405);
  assert.equal((await handle(mk('/user', { key: '' }), {}, f)).status, 401);
  assert.equal((await handle(mk('/user', { key: 'a b;c' }), {}, f)).status, 401);
  assert.equal(log.length, 0);   // nie etwas an eodhd.com geschickt
});

test('Worker: Vorabfrage (OPTIONS) und eigene Herkunft per ALLOWED_ORIGIN', async () => {
  const r = await handle(new Request('https://w.example.workers.dev/user', { method: 'OPTIONS', headers: { origin: 'https://x.example' } }), { ALLOWED_ORIGIN: 'https://x.example' });
  assert.equal(r.status, 204);
  assert.match(r.headers.get('access-control-allow-headers'), /x-eod-key/);
  const e = await handle(mk('/user'), { ALLOWED_ORIGIN: 'https://x.example' }, okFetch([]));
  assert.equal(e.status, 403);
});

test('Worker: Fehler von eodhd.com werden mit Status durchgereicht, Netzfehler = 502', async () => {
  const r = await handle(mk('/user'), {}, async () => new Response('{}', { status: 402 }));
  assert.equal(r.status, 402);
  const e = await handle(mk('/user'), {}, async () => { throw new Error('down'); });
  assert.equal(e.status, 502);
});

test('App: Worker-Adresse speichern, prüfen und Abruf darüber leiten', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const eod = await import('../js/eodhd.js');
  assert.throws(() => eod.setWorker('http://unsicher.example'), /https/);
  assert.throws(() => eod.setWorker('javascript:alert(1)'), /https/);
  eod.setWorker(' https://eodhd-proxy.me.workers.dev/ ');
  assert.equal(eod.getWorker(), 'https://eodhd-proxy.me.workers.dev');
  eod.setKey('abcdef123456');
  const seen = [];
  globalThis.fetch = async (url, opt) => { seen.push({ url, opt }); return new Response('{"dailyRateLimit":20,"apiRequests":3,"apiRequestsDate":"2026-12-12","email":"x"}', { status: 200 }); };
  const u = await eod.usage('2026-12-12');
  assert.equal(u.used, 3);
  assert.ok(seen[0].url.startsWith('https://eodhd-proxy.me.workers.dev/user?'));
  assert.ok(!seen[0].url.includes('api_token') && !seen[0].url.includes('abcdef123456'));   // Schlüssel nicht in der Adresse
  assert.equal(seen[0].opt.headers['x-eod-key'], 'abcdef123456');
  eod.setWorker('');
  await eod.usage('2026-12-12');
  assert.ok(seen[1].url.startsWith('https://eodhd.com/api/user?') && seen[1].url.includes('api_token=abcdef123456'));
});

test('Worker: Namenssuche mit Leerzeichen (%20) ist erlaubt, Schrägstrich nicht', async () => {
  const log = [];
  const r = await handle(mk('/search/Nestle%20N?limit=15'), {}, okFetch(log));
  assert.equal(r.status, 200);
  assert.ok(log[0].startsWith('https://eodhd.com/api/search/Nestle%20N?'));
  assert.equal((await handle(mk('/search/a/b'), {}, okFetch([]))).status, 404);
  assert.equal((await handle(mk('/search/' + 'x'.repeat(130)), {}, okFetch([]))).status, 404);
});

test('Namenssuche: Suchbegriff bereinigen, SIX bevorzugen, unsichere Treffer erkennen', async () => {
  const eod = await import('../js/eodhd.js');
  assert.equal(eod.cleanQuery('World (Vanguard FTSE All-World Dis)'), 'Vanguard FTSE All-World');
  assert.equal(eod.cleanQuery('Nestlé N'), 'Nestlé N');
  const res = [
    { Code: 'NSRGY', Exchange: 'US', Name: 'Nestle SA ADR', Type: 'Common Stock', Currency: 'USD', ISIN: 'US6410694060' },
    { Code: 'NESN', Exchange: 'SW', Name: 'Nestle SA', Type: 'Common Stock', Currency: 'CHF', ISIN: 'CH0038863350', isPrimary: true },
    { Code: 'NESNX', Exchange: 'INDX', Name: 'Nestle Index', Type: 'Index', Currency: 'CHF' }
  ];
  const r = eod.rankHits(res, 'Nestlé N', 'CHF');
  assert.equal(r.hits[0].ticker, 'NESN.SW'); assert.equal(r.hits.length, 2); assert.ok(r.sure);
  const u = eod.rankHits([{ Code: 'GLB', Exchange: 'US', Name: 'Something Else', Type: 'ETF', Currency: 'USD' }], 'Global Stocks', '');
  assert.equal(u.sure, false);
  assert.deepEqual(eod.rankHits([], 'x').hits, []);
});

test('Namenssuche über den Worker und Kurse für bestätigten Ticker ohne ISIN', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const eod = await import('../js/eodhd.js');
  eod.setWorker('https://w.example.workers.dev'); eod.setKey('abcdef123456');
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    if (url.includes('/search/')) return new Response(JSON.stringify([{ Code: 'NESN', Exchange: 'SW', Name: 'Nestle SA', Type: 'Common Stock', Currency: 'CHF', ISIN: 'CH0038863350', isPrimary: true }]), { status: 200 });
    return new Response(JSON.stringify([{ date: '2026-12-11', close: 80.5 }]), { status: 200 });
  };
  const m = await eod.searchByName('Nestle N', 'CHF');
  assert.equal(m.hits[0].ticker, 'NESN.SW');
  assert.ok(seen[0].startsWith('https://w.example.workers.dev/search/Nestle%20N?'));
  const p = { id: 'p1', name: 'Nestle N', qty: 10, currency: 'CHF', eodTicker: m.hits[0].ticker, matchCur: m.hits[0].cur, matchIsin: m.hits[0].isin };
  const r = await eod.fetchPrices([p, { id: 'p2', name: 'Global Stocks', qty: 1 }], { today: '2026-12-12' });
  assert.equal(r.json.kurse.length, 1); assert.equal(r.json.kurse[0].ticker, 'NESN.SW'); assert.equal(r.json.kurse[0].isin, 'CH0038863350');
  assert.deepEqual(r.noIsin, ['p2']);
  assert.equal(r.calls, 1);   // gemerkter Ticker: nur der Kursabruf
  // veralteter Worker: klare Meldung
  globalThis.fetch = async () => new Response('Pfad nicht erlaubt.', { status: 404 });
  await assert.rejects(() => eod.searchByName('Roche Holding', ''), /veraltet/);
});

test('Worker-Adresse im Haushalt-Stand: gilt auf allen Geräten, der Schlüssel nie', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const eod = await import('../js/eodhd.js');
  eod.setWorker(''); eod.setKey('geheimerschluessel1');
  const state = { settings: {} };
  eod.useWorkerProvider(() => state.settings.eodWorker || '');
  assert.equal(eod.getWorker(), '');
  eod.saveSharedWorker(' https://eodhd-proxy.me.workers.dev/ ', { mutate: (fn) => fn(state) });
  assert.equal(state.settings.eodWorker, 'https://eodhd-proxy.me.workers.dev');
  assert.equal(eod.getWorker(), 'https://eodhd-proxy.me.workers.dev');          // z. B. auf dem Handy, ohne lokale Eingabe
  assert.ok(!JSON.stringify(state).includes('geheimerschluessel1'));              // Schlüssel nie im Stand (Sync, Sicherung, Export)
  assert.throws(() => eod.saveSharedWorker('http://unsicher.example', { mutate: (fn) => fn(state) }), /https/);
  assert.equal(state.settings.eodWorker, 'https://eodhd-proxy.me.workers.dev');   // ungültig ändert nichts
  eod.saveSharedWorker('', { mutate: (fn) => fn(state) });
  assert.equal('eodWorker' in state.settings, false);
  eod.useWorkerProvider(null);
});
