// Automatische Sicherung in Google Drive: höchstens eine pro Tag, nur nach einer Änderung, nur wenn Drive verbunden ist.
// Dazu die Erinnerung, wenn die letzte Sicherung (Drive, Abgleich oder JSON-Datei) zu alt ist. Einstellungen liegen pro Gerät im localStorage.
const K = { on: 'budget.autobackup.on', last: 'budget.autobackup.last', stamp: 'budget.autobackup.stamp', err: 'budget.autobackup.err', any: 'budget.backup.last', remind: 'budget.backup.remind', sync: 'budget.sync.lastBackup' };
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
const get = (k) => (ls() && ls().getItem(k)) || '';
const set = (k, v) => { const l = ls(); if (l) { if (v === '' || v == null) l.removeItem(k); else l.setItem(k, v); } };

export const isOn = () => get(K.on) !== '0';
export const setOn = (v) => set(K.on, v ? '1' : '0');
export const remindDays = () => { const v = get(K.remind); return v === '' ? 14 : Number(v); };   // 0 = aus
export const setRemindDays = (n) => set(K.remind, String(n));
export const lastAuto = () => get(K.last);
export const lastError = () => get(K.err);
/** Zeitpunkt der letzten Sicherung irgendeiner Art (Drive, Abgleich mit Drive, JSON-Datei), ISO oder ''. */
export const lastAny = () => [get(K.any), get(K.sync)].filter(Boolean).sort().pop() || '';
/** Eine Sicherung merken (von Hand, automatisch oder JSON-Datei). */
export const markBackup = (now = new Date()) => set(K.any, now.toISOString());

const dayOf = (d) => { const x = new Date(d), p = (n) => String(n).padStart(2, '0'); return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate()); };
/** Reine Regel: sichern, wenn eingeschaltet, seit der letzten automatischen Sicherung etwas geändert wurde und heute noch keine lief. */
export function autoBackupDue({ on, lastAuto: la, stateStamp, lastStamp, now }) {
  if (!on || !stateStamp) return false;
  if (stateStamp === lastStamp) return false;                 // nichts geändert
  return !la || dayOf(la) !== dayOf(now);                     // höchstens einmal pro Kalendertag
}
/** Reine Regel: erinnern, wenn Daten da sind und die letzte Sicherung länger als `days` her ist (0 = aus). Gibt Alter in Tagen oder null (nie gesichert: Infinity). */
export function reminderAge({ days, last, hasData, now }) {
  if (!(days > 0) || !hasData) return null;
  if (!last) return Infinity;
  const age = Math.floor((new Date(now) - new Date(last)) / 86400000);
  return age >= days ? age : null;
}
export const reminderNow = (hasData, now = new Date()) => reminderAge({ days: remindDays(), last: lastAny(), hasData, now });

/** Nach einem erfolgreichen Abgleich aufrufen. Öffnet nie ein Anmeldefenster; Fehler werden nur gemerkt. */
export async function maybeAutoBackup(drive, store, now = new Date()) {
  try {
    if (!drive.wasConnected() || !drive.hasToken()) return false;
    const doc = store.makeDocument();
    if (!autoBackupDue({ on: isOn(), lastAuto: lastAuto(), stateStamp: doc.updatedAt, lastStamp: get(K.stamp), now })) return false;
    await drive.writeBackup(doc, 'auto');
    set(K.last, now.toISOString()); set(K.stamp, doc.updatedAt); set(K.err, ''); markBackup(now);
    return true;
  } catch (e) { set(K.err, e.message || 'Fehler'); return false; }
}
