// Abgleich mit Google Drive: nie still überschreiben, bei Zweifel fragen.
import * as drive from './drive.js';
import * as store from './store.js';
import { decideSync } from './syncdecision.js';
import { maybeAutoBackup } from './autobackup.js';

const LS = { last: 'budget.sync.lastRemote', backup: 'budget.sync.lastBackup' };
export const status = { state: drive.wasConnected() ? 'idle' : 'off', message: '', pending: null };
const listeners = new Set();
export const onStatus = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((f) => f(status));
let hooks = { decide: async () => 'later' };
export const setHooks = (h) => { hooks = h; };
export const decideHook = (kind, info) => hooks.decide(kind, info);
let busy = false, timer = 0;

export const lastBackup = () => localStorage.getItem(LS.backup) || '';
const lastRemote = () => localStorage.getItem(LS.last) || '';
const setLast = (stamp) => { localStorage.setItem(LS.last, stamp); localStorage.setItem(LS.backup, new Date().toISOString()); };

function set(state, message = '') { status.state = state; status.message = message; emit(); }

async function readRemoteDoc(info) {
  const { doc, error } = store.parseDocument(await drive.remoteRead(info.id));
  if (error) throw new Error('Die Datei in Drive ist nicht lesbar: ' + error);
  return doc;
}

export async function upload() {
  const doc = store.makeDocument();
  await drive.remoteWrite(doc);
  setLast(doc.updatedAt);
}
async function download(info) {
  const doc = await readRemoteDoc(info);
  await store.replaceState(doc.data, { reason: 'Vor dem Laden aus Drive', keepStamp: true });
  setLast(store.get().updatedAt);
}

/**
 * Stand mit Drive vergleichen und handeln.
 * opts.interactive: darf das Google-Anmeldefenster öffnen (Knopf). Sonst nur stilles Anmelden, wenn schon erlaubt.
 */
export async function check({ interactive = false } = {}) {
  if (busy) return; busy = true;
  try {
    if (!interactive && !drive.wasConnected()) { set('off'); return; }
    if (!drive.hasToken()) {
      try { await drive.getToken(interactive ? true : false); }
      catch (e) { set(interactive ? 'error' : 'needsLogin', interactive ? e.message : 'Bitte mit Drive verbinden'); return; }
    }
    set('syncing');
    const info = await drive.remoteInfo();
    let remoteStamp = info ? info.updatedAt : null;
    let remoteDoc = null;
    if (info && !remoteStamp) { remoteDoc = await readRemoteDoc(info); remoteStamp = remoteDoc.updatedAt; }
    const local = store.get();
    const d = decideSync({ local: local.updatedAt, lastRemote: lastRemote(), remote: remoteStamp, localEmpty: store.isEmpty() });
    if (d === 'none') { if (remoteStamp === local.updatedAt) setLast(local.updatedAt); set('idle'); return; }
    if (d === 'upload') { await upload(); set('idle'); return; }
    // ask-download oder conflict: Nutzer entscheidet
    status.pending = { kind: d, remoteStamp, info };
    set('attention', d === 'conflict' ? 'Konflikt: Handy und Laptop wurden beide geändert' : 'Neuere Version in Drive');
    const choice = await hooks.decide(d, { remoteStamp, localStamp: local.updatedAt });
    if (choice === 'download') { await download(info); status.pending = null; set('idle'); }
    else if (choice === 'upload') { status.pending = null; setLast(remoteStamp || ''); await upload(); set('idle'); }
    else set('attention', d === 'conflict' ? 'Konflikt ungelöst, es wird nichts gesichert' : 'Neuere Version in Drive ungeladen');
  } catch (e) {
    set("error", e.message === "Offline" ? "Offline: Sicherung folgt später" : e.message);
  } finally {
    busy = false;
    if (status.state === 'idle') maybeAutoBackup(drive, store).then(() => emit());   // höchstens eine Sicherung pro Tag
    if (status.state === 'idle' && store.get().updatedAt !== lastRemote()) scheduleUpload();   // Änderung während des Sicherns
  }
}

/** Nach Änderungen: entprellt sichern (nur wenn verbunden und kein offener Konflikt). */
export function scheduleUpload() {
  if (!drive.wasConnected() || status.state === 'attention') return;
  clearTimeout(timer);
  timer = setTimeout(() => check({ interactive: false }), 4000);
}
export async function connect() { await check({ interactive: true }); }
export function disconnect() { drive.disconnect(); localStorage.removeItem(LS.last); set('off'); }
