// Zentraler Zustand: Laden, Ändern (mutate), Speichern (entprellt), Abonnenten.
import { dbGet, dbSet } from './db.js';
import { emptyState, migrate, validateDocument, SCHEMA_VERSION } from './model.js';
import { diffStates, applyDiff, describeChange } from './backup.js';

let state = emptyState();
const subs = new Set();
const changeSubs = new Set();
let saveTimer = 0, lastStamp = '';
const history = [];                 // {text, changes, label, at}: Zustand vor jeder Änderung (Text) und was sich geändert hat, für «Rückgängig»
const HISTORY_MAX = 30;
const future = [];                  // zurückgenommene Einträge (gleiche Form), für «Vorwärts»
function entryFor(beforeText, afterState) {
  let changes = [];
  try { changes = diffStates(afterState, JSON.parse(beforeText)); } catch { changes = []; }
  return { text: beforeText, changes, label: describeChange(changes), at: new Date().toISOString() };
}

export const get = () => state;
/** Fremde Daten (Sicherung) auf das aktuelle Schema bringen, ohne den Zustand zu ändern. */
export const migrateData = (d) => migrate(JSON.parse(JSON.stringify(d)));
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
/** Wird nur bei echten Datenänderungen aufgerufen (nicht beim Laden), z. B. für die Drive-Sicherung. */
export const onChange = (fn) => { changeSubs.add(fn); };

function stamp() {
  let t = new Date().toISOString();
  if (t <= lastStamp) t = new Date(new Date(lastStamp).getTime() + 1).toISOString();
  lastStamp = t;
  return t;
}

export async function init() {
  const saved = await dbGet('state');
  state = saved ? migrate(saved) : emptyState();
  lastStamp = state.updatedAt || '';
  return state;
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 200);
}
export async function flush() {
  clearTimeout(saveTimer); saveTimer = 0;
  try { await dbSet('state', state); } catch (e) { console.error('Speichern fehlgeschlagen', e); }
}

/** Daten ändern. fn bekommt den Zustand und ändert ihn direkt; Fehler (Eingabeprüfung) werden weitergereicht, ohne zu speichern. */
export function mutate(fn) {
  const backup = JSON.stringify(state);
  try { fn(state); }
  catch (e) { state = migrate(JSON.parse(backup)); throw e; }
  state.updatedAt = stamp();
  history.push(entryFor(backup, state)); if (history.length > HISTORY_MAX) history.shift();
  future.length = 0;
  persist();
  subs.forEach((f) => f());
  changeSubs.forEach((f) => f());
}
export const canUndo = () => history.length > 0;
export const canRedo = () => future.length > 0;
/** Letzte Änderung zurücknehmen. Gibt den Text dazu zurück (false, wenn nichts mehr da ist). */
export function undo() {
  if (!history.length) return false;
  const e = history.pop();
  future.push({ ...e, text: JSON.stringify(state) });
  state = migrate(JSON.parse(e.text));
  state.updatedAt = stamp();
  persist();
  subs.forEach((f) => f());
  changeSubs.forEach((f) => f());
  return e.label || 'Änderung';
}
/** Zurückgenommene Änderung wiederholen. Gibt den Text dazu zurück. */
export function redo() {
  if (!future.length) return false;
  const e = future.pop();
  history.push({ ...e, text: JSON.stringify(state) });
  state = migrate(JSON.parse(e.text));
  state.updatedAt = stamp();
  persist();
  subs.forEach((f) => f());
  changeSubs.forEach((f) => f());
  return e.label || 'Änderung';
}
/** Liste der letzten Änderungen, neueste zuerst: {index, label, at, canRevert}. */
export const changeLog = () => history.map((e, index) => ({ index, label: e.label, at: e.at, canRevert: e.changes.length > 0 })).reverse();
/** Eine einzelne frühere Änderung rückgängig machen, ohne die späteren zu verlieren. Gibt die Zahl der zurückgesetzten Punkte zurück. */
export function revertChange(index) {
  const e = history[index];
  if (!e || !e.changes.length) return 0;
  const before = JSON.parse(e.text);
  let n = 0;
  mutate((s) => { n = applyDiff(s, before, e.changes.map((c) => c.key)); if (!n) throw new Error('Nichts zu ändern.'); });
  return n;
}

export function isEmpty() { return state.accounts.length === 0 && state.transactions.length === 0; }

/** Vorherigen Stand sichern (für «Rückgängig» nach Import / Laden aus Drive). */
async function snapshot(reason) {
  if (isEmpty()) return;
  await dbSet('previous', { savedAt: new Date().toISOString(), reason, data: state });
}
export async function getSnapshot() { return dbGet('previous'); }

/** Ganzen Zustand ersetzen (Import, Drive laden, Wiederherstellen). Der alte Stand wird vorher als «previous» abgelegt. */
export async function replaceState(newData, { reason = 'Ersetzt', keepStamp = false } = {}) {
  await snapshot(reason);
  history.length = 0; future.length = 0;
  state = migrate(JSON.parse(JSON.stringify(newData)));
  if (!keepStamp) state.updatedAt = stamp(); else lastStamp = state.updatedAt;
  await flush();
  subs.forEach((f) => f());
  if (!keepStamp) changeSubs.forEach((f) => f());
}

// ---- Sicherungsdatei (Export / Drive) ----
export function deviceId() {
  let id = localStorage.getItem('budget.device');
  if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('budget.device', id); }
  return id;
}
export function makeDocument() {
  return { app: 'budget', schema: SCHEMA_VERSION, updatedAt: state.updatedAt, savedAt: new Date().toISOString(), device: deviceId(), data: state };
}
/** Liest eine Sicherungsdatei (Text) und gibt {doc} oder {error} zurück. */
export function parseDocument(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { return { error: 'Die Datei ist kein gültiges JSON.' }; }
  const err = validateDocument(doc);
  return err ? { error: err } : { doc };
}
