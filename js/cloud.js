// Anmeldung (Firebase Auth) und gemeinsamer Abgleich über Firestore für den Haushalt (zwei Personen).
// Ablauf wie bei Drive: Stand vergleichen (syncdecision.js), nie still überschreiben, im Zweifel fragen.
// Lokal bleibt IndexedDB die Hauptablage, die App läuft offline weiter und gleicht später ab.
import { firebaseConfig } from './firebase-config.js';
import * as store from './store.js';
import { decideSync } from './syncdecision.js';

export const configured = !!firebaseConfig;
export const status = { state: configured ? 'loading' : 'off', message: '', email: '', members: [] };
// Zustände: off (nicht eingerichtet) · loading · signedout · nohousehold · idle · syncing · attention · error
const listeners = new Set();
export const onStatus = (fn) => listeners.add(fn);
const set = (state, message = '') => { status.state = state; status.message = message; listeners.forEach((f) => f(status)); };
let hooks = { decide: async () => 'later' };
export const setHooks = (h) => { hooks = h; };

let fb = null, auth = null, db = null, hid = '', unsub = null, timer = 0, busy = false, again = false;
const LS = (k) => `budget.cloud.${k}.${hid}`;
const lastRemote = () => localStorage.getItem(LS('last')) || '';
const setLast = (stamp) => { localStorage.setItem(LS('last'), stamp); localStorage.setItem(LS('at'), new Date().toISOString()); };
export const lastSync = () => (hid ? localStorage.getItem(LS('at')) || '' : '');
const dataRef = () => fb.doc(db, 'households', hid, 'data', 'state');

// ---- Verpacken (gzip + base64), damit auch viele Jahre Buchungen unter dem Firestore-Limit von 1 MB bleiben
async function pack(obj) {
  const text = JSON.stringify(obj);
  let bytes = new TextEncoder().encode(text), enc = 'json';
  if (typeof CompressionStream !== 'undefined') {
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); enc = 'gzip';
  }
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { enc, payload: btoa(bin) };
}
async function unpack({ enc, payload }) {
  const bin = atob(payload); let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (enc === 'gzip') bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---- Start
export async function init() {
  if (!configured) return;
  try {
    fb = await import('./vendor/firebase.js');
    const app = fb.initializeApp(firebaseConfig);
    auth = fb.getAuth(app);
    db = fb.initializeFirestore(app, {});
    await fb.setPersistence(auth, fb.browserLocalPersistence);
  } catch (e) { set('error', 'Firebase konnte nicht geladen werden: ' + e.message); return; }
  fb.onAuthStateChanged(auth, async (user) => {
    if (unsub) { unsub(); unsub = null; }
    hid = '';
    if (!user) { status.email = ''; status.members = []; set('signedout'); return; }
    status.email = (user.email || '').toLowerCase();
    await findHousehold();
  });
}
const nice = (e) => ({ 'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.', 'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.', 'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht.', 'auth/invalid-email': 'Ungültige E-Mail-Adresse.', 'auth/email-already-in-use': 'Diese E-Mail ist schon registriert. Bitte anmelden.', 'auth/weak-password': 'Das Passwort ist zu schwach (mindestens 6 Zeichen).', 'auth/too-many-requests': 'Zu viele Versuche. Bitte später nochmals probieren.', 'auth/network-request-failed': 'Keine Verbindung zum Internet.' }[e.code] || e.message);
export async function login(email, password) {
  try { await fb.signInWithEmailAndPassword(auth, email.trim(), password); } catch (e) { throw new Error(nice(e)); }
}
export async function register(email, password) {
  try { await fb.createUserWithEmailAndPassword(auth, email.trim(), password); } catch (e) { throw new Error(nice(e)); }
}
export async function resetPassword(email) { try { await fb.sendPasswordResetEmail(auth, email.trim()); } catch (e) { throw new Error(nice(e)); } }
export async function logout() { await store.flush(); await fb.signOut(auth); }

// ---- Haushalt
async function findHousehold() {
  set('syncing');
  try {
    const snap = await fb.getDocs(fb.query(fb.collection(db, 'households'), fb.where('memberEmails', 'array-contains', status.email)));
    let docs = snap.docs;
    if (!docs.length) {                       // erster Login: Haushalt nur für diese Person anlegen, damit überall automatisch abgeglichen wird
      await fb.addDoc(fb.collection(db, 'households'), { memberEmails: [status.email], createdAt: fb.serverTimestamp() });
      docs = (await fb.getDocs(fb.query(fb.collection(db, 'households'), fb.where('memberEmails', 'array-contains', status.email)))).docs;
    }
    const pick = docs.slice().sort((a, b) => (a.id < b.id ? -1 : 1))[0];   // bei mehreren immer denselben (kleinste ID) nehmen
    hid = pick.id; status.members = pick.data().memberEmails || [];
    start();
  } catch (e) { set('error', e.code === 'permission-denied' ? 'Keine Berechtigung: Firestore-Regeln prüfen (firestore.rules).' : e.message); }
}
/** Zweite Person zum Haushalt hinzufügen (sie meldet sich mit dieser E-Mail an und sieht dieselben Daten). */
export async function addPartner(partnerEmail) {
  const p = String(partnerEmail || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(p)) throw new Error('Bitte eine gültige E-Mail-Adresse eingeben.');
  if (!hid) throw new Error('Noch nicht angemeldet.');
  const memberEmails = [...new Set([...status.members, status.email, p])];
  if (memberEmails.length > 2) throw new Error('Ein Haushalt hat höchstens zwei Personen.');
  await fb.setDoc(fb.doc(db, 'households', hid), { memberEmails }, { merge: true });
  status.members = memberEmails; listeners.forEach((f) => f(status));
}
function start() {
  unsub = fb.onSnapshot(dataRef(), (snap) => { if (!snap.metadata.hasPendingWrites) check(snap); }, (e) => set('error', e.message));
}

// ---- Abgleich
async function check(snap) {
  if (!hid) return;
  if (busy) { again = true; return; } busy = true;
  try {
    set('syncing');
    snap = snap || await fb.getDoc(dataRef());
    const remote = snap.exists() ? snap.data() : null;
    const local = store.get();
    const d = decideSync({ local: local.updatedAt, lastRemote: lastRemote(), remote: remote ? remote.updatedAt : null, localEmpty: store.isEmpty() });
    if (d === 'none') { if (remote && remote.updatedAt === local.updatedAt) setLast(local.updatedAt); set('idle'); return; }
    if (d === 'upload') { await upload(remote ? remote.updatedAt : null); set('idle'); return; }
    if (d === 'ask-download') { await download(remote); set('idle'); return; }   // Partner hat geändert (oder neues Gerät): hier nichts Ungesichertes, also still laden; der alte Stand wird zwischengespeichert
    set('attention', d === 'conflict' ? 'Konflikt: hier und beim Partner wurde geändert' : 'Neuer Stand in der Cloud');
    const choice = await hooks.decide(d, { remoteStamp: remote.updatedAt, localStamp: local.updatedAt, source: 'der Cloud (Firebase)' });
    if (choice === 'download') { await download(remote); set('idle'); }
    else if (choice === 'upload') { setLast(remote.updatedAt); await upload(remote.updatedAt); set('idle'); }
    else set('attention', 'Nicht abgeglichen: Entscheidung offen');
  } catch (e) {
    set('error', !navigator.onLine ? 'Offline: Abgleich folgt später' : e.code === 'permission-denied' ? 'Keine Berechtigung: Firestore-Regeln prüfen.' : e.message);
  } finally {
    busy = false;
    if (again) { again = false; scheduleUpload(); }
  }
}
async function download(remote) {
  const data = await unpack(remote);
  await store.replaceState(data, { reason: 'Vor dem Laden aus der Cloud', keepStamp: true });
  setLast(store.get().updatedAt);
}
/** Hochladen; bricht ab, wenn der Partner inzwischen etwas Neueres gespeichert hat (dann entscheidet check()). */
async function upload(expectedRemote) {
  const doc = store.makeDocument();
  const { enc, payload } = await pack(doc.data);
  await fb.runTransaction(db, async (tx) => {
    const cur = await tx.get(dataRef());
    const curStamp = cur.exists() ? cur.data().updatedAt : null;
    if ((curStamp || null) !== (expectedRemote || null)) throw Object.assign(new Error('Inzwischen geändert'), { code: 'stale' });
    tx.set(dataRef(), { updatedAt: doc.updatedAt, schema: doc.schema, enc, payload, device: doc.device, by: status.email, savedAt: doc.savedAt });
  }).catch((e) => { if (e.code === 'stale') { again = true; return; } throw e; });
  if (!again) setLast(doc.updatedAt);
}
store.onChange(() => scheduleUpload());
export function scheduleUpload() {
  if (!hid || status.state === 'attention') return;
  clearTimeout(timer);
  timer = setTimeout(() => check(), 1500);
}
export const syncNow = () => check();
window.addEventListener('online', () => { if (hid) check(); });
