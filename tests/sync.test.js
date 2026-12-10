// Prüft den Drive-Abgleich gegen eine nachgebaute Drive-Schnittstelle (fetch-Attrappe): Sichern, Laden, Konflikt, nie still überschreiben.
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- Umgebung nachbauen
const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.window = { google: { accounts: { oauth2: { initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }), revoke() {} } } } };
globalThis.document = {};
globalThis.google = globalThis.window.google;
const kv = new Map();
globalThis.indexedDB = { open() {
  const r = {};
  const store = { get: (k) => { const q = {}; setTimeout(() => { q.result = kv.get(k); q.onsuccess && q.onsuccess(); }); return q; }, put: (v, k) => { kv.set(k, v); } };
  const db = { createObjectStore() {}, transaction: () => { const t = { objectStore: () => ({ ...store, get: store.get }) }; setTimeout(() => t.oncomplete && t.oncomplete(), 0); return t; } };
  setTimeout(() => { r.result = db; r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess && r.onsuccess(); });
  return r;
} };

// ---- Drive-Attrappe
const files = new Map();   // id -> {name, parents, appProperties, body, mime}
let seq = 0;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url); const method = opts.method || 'GET';
  const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o, text: async () => JSON.stringify(o) });
  if (u.pathname === '/drive/v3/files' && method === 'GET') {
    const q = u.searchParams.get('q');
    const name = /name='([^']+)'/.exec(q)[1];
    const folder = q.includes('google-apps.folder');
    const hits = [...files.entries()].filter(([, f]) => f.name === name && !!f.folder === folder).map(([id, f]) => ({ id, modifiedTime: 'x', appProperties: f.appProperties }));
    return json({ files: hits });
  }
  if (u.pathname === '/drive/v3/files' && method === 'POST') { const b = JSON.parse(opts.body); const id = 'f' + ++seq; files.set(id, { name: b.name, folder: true }); return json({ id }); }
  if (u.pathname.startsWith('/upload/drive/v3/files')) {
    const parts = opts.body.split(/--bud\w+/).filter((p) => p.includes('Content-Type'));
    const meta = JSON.parse(parts[0].split('\r\n\r\n')[1].trim()); const body = parts[1].split('\r\n\r\n')[1].replace(/\r\n$/, '');
    if (method === 'POST') { const id = 'f' + ++seq; files.set(id, { name: meta.name, appProperties: meta.appProperties, body }); return json({ id }); }
    const id = u.pathname.split('/').pop(); const f = files.get(id); f.appProperties = meta.appProperties; f.body = body; return json({ id });
  }
  const m = /\/drive\/v3\/files\/(\w+)$/.exec(u.pathname);
  if (m && u.searchParams.get('alt') === 'media') return { ok: true, status: 200, text: async () => files.get(m[1]).body };
  throw new Error('unerwartet: ' + method + ' ' + url);
};

const store = await import('../js/store.js');
const sync = await import('../js/sync.js');
const model = await import('../js/model.js');
const { demoState } = await import('../js/seed.js');
const drive = await import('../js/drive.js');

let decisions = [];
let nextChoice = 'later';
sync.setHooks({ decide: async (kind) => { decisions.push(kind); return nextChoice; } });
const remoteDoc = () => JSON.parse([...files.values()].find((f) => f.name === 'budget-backup.json').body);
const addTx = (amount) => store.mutate((s) => model.addTransaction(s, { accountId: s.accounts[0].id, date: '2026-06-02', categoryId: model.INCOME, amount }));

test('Erstes Sichern legt Ordner und Datei an', async () => {
  await store.replaceState(demoState('2026-06-15'), { reason: 'test' });
  await sync.check({ interactive: true });
  assert.equal(sync.status.state, 'idle');
  assert.equal(remoteDoc().updatedAt, store.get().updatedAt);
  assert.equal(remoteDoc().app, 'budget');
  assert.equal(sync.status.pending, null);
});

test('Lokale Änderung wird in dieselbe Datei geschrieben (nicht neu angelegt)', async () => {
  const before = files.size;
  addTx(1000);
  await sync.check();
  assert.equal(files.size, before);
  assert.equal(remoteDoc().updatedAt, store.get().updatedAt);
  assert.equal(decisions.length, 0);
});

test('Neuerer Stand in Drive: es wird gefragt, bei «später» bleibt lokal unverändert', async () => {
  const f = [...files.values()].find((x) => x.name === 'budget-backup.json');
  const doc = JSON.parse(f.body); doc.updatedAt = '2999-01-01T00:00:00.000Z'; doc.data.updatedAt = doc.updatedAt; doc.data.accounts[0].name = 'VonAnderemGerät';
  f.body = JSON.stringify(doc); f.appProperties = { updatedAt: doc.updatedAt };
  const localName = store.get().accounts[0].name;
  await sync.check();
  assert.deepEqual(decisions, ['ask-download']);
  assert.equal(store.get().accounts[0].name, localName);
  assert.equal(sync.status.state, 'attention');
  assert.equal(remoteDoc().updatedAt, '2999-01-01T00:00:00.000Z');
});

test('Konflikt (beide geändert): bei «später» wird NICHT überschrieben', async () => {
  decisions = [];
  addTx(500);                                   // lokal geändert, Drive ist 2999 -> beide geändert
  await sync.check();
  assert.deepEqual(decisions, ['conflict']);
  assert.equal(remoteDoc().updatedAt, '2999-01-01T00:00:00.000Z');
  sync.scheduleUpload();                         // automatische Sicherung bleibt gesperrt
});

test('Konflikt: «Drive laden» ersetzt lokal und legt den alten Stand zur Seite', async () => {
  decisions = []; nextChoice = 'download';
  await sync.check();
  assert.equal(store.get().accounts[0].name, 'VonAnderemGerät');
  assert.equal(store.get().updatedAt, '2999-01-01T00:00:00.000Z');
  const prev = await store.getSnapshot();
  assert.ok(prev && prev.data.transactions.length > 0);
  assert.equal(sync.status.state, 'idle');
  decisions = [];
  await sync.check();                            // danach ist alles gleich
  assert.deepEqual(decisions, []);
});

test('Konflikt: «Lokal sichern» überschreibt Drive bewusst', async () => {
  const f = [...files.values()].find((x) => x.name === 'budget-backup.json');
  const doc = JSON.parse(f.body); doc.updatedAt = '3000-01-01T00:00:00.000Z'; doc.data.updatedAt = doc.updatedAt; f.body = JSON.stringify(doc); f.appProperties = { updatedAt: doc.updatedAt };
  addTx(700);
  decisions = []; nextChoice = 'upload';
  await sync.check();
  assert.deepEqual(decisions, ['conflict']);
  assert.equal(remoteDoc().updatedAt, store.get().updatedAt);
});

test('Neues Gerät (leer, nie abgeglichen): fragt vor dem Laden', async () => {
  await store.replaceState(model.emptyState(), { reason: 'neues Gerät', keepStamp: true });
  localStorage.removeItem('budget.sync.lastRemote');
  decisions = []; nextChoice = 'download';
  await sync.check();
  assert.deepEqual(decisions, ['ask-download']);
  assert.ok(store.get().accounts.length > 0);
});

test('Offline: kein Absturz, Hinweis im Status', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  // Token ist noch gültig -> Fehler kommt beim Abruf
  const realFetch = globalThis.fetch; globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await sync.check();
  assert.equal(sync.status.state, 'error');
  globalThis.fetch = realFetch;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  drive.disconnect();
});
