// Sicherungs-Bereich: Drive-Sicherungen, JSON-Datei, Wiederherstellen (ganz oder einzelne Unterschiede).
import { esc, modal, toast, confirmDialog, download, pickTextFile } from './dom.js';
import * as store from './store.js';
import * as drive from './drive.js';
import { diffStates, applyDiff } from './backup.js';
import { actions, rerender } from './ui-common.js';
import { todayISO } from './format.js';
import { isOn, setOn, remindDays, setRemindDays, lastAuto, lastError, lastAny, markBackup } from './autobackup.js';

const fmtTime = (iso) => { if (!iso) return '–'; const d = new Date(iso); return d.toLocaleDateString('de-CH') + ' ' + d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); };
const OP = { restore: 'wiederherstellen', remove: 'entfernen', change: 'zurücksetzen' };
const KIND = { tx: 'Buchungen', account: 'Konten', group: 'Gruppen', category: 'Kategorien', budget: 'Budget-Zuweisungen' };

export function backupCardHtml() {
  const on = drive.wasConnected();
  return `<h2 class="sec">Sicherung</h2>
    <div class="card"><p class="muted">Sicherungen sind JSON-Dateien. Beim Wiederherstellen siehst du die Unterschiede und kannst alles ersetzen oder nur einzelne Punkte übernehmen. Der jetzige Stand lässt sich danach mit ↶ zurücknehmen.</p>
      <div class="actions wrap">
        <button class="btn primary" data-act="bk-drive-save">In Google Drive sichern</button>
        <button class="btn" data-act="bk-drive-restore">Aus Google Drive wiederherstellen</button>
        <button class="btn" data-act="bk-file-save">JSON herunterladen</button>
        <button class="btn" data-act="bk-file-restore">JSON hochladen und wiederherstellen</button>
      </div>${on ? '' : '<p class="muted">Drive-Knöpfe fragen bei Bedarf nach der Google-Anmeldung.</p>'}
      <label class="toggle"><span>Täglich automatisch in Drive sichern<br><small class="muted">Nach einer Änderung höchstens einmal pro Tag, als eigene Datei im Ordner «${esc(drive.folderName)}». Nur wenn Drive verbunden ist, nur auf diesem Gerät eingestellt.</small></span><input type="checkbox" id="bk-auto"${isOn() ? ' checked' : ''}></label>
      <p class="muted">Letzte automatische Sicherung: ${lastAuto() ? esc(fmtTime(lastAuto())) : 'noch keine'} · letzte Sicherung überhaupt: ${lastAny() ? esc(fmtTime(lastAny())) : 'noch keine'}${lastError() ? ' · <span class="bad">Fehler: ' + esc(lastError()) + '</span>' : ''}</p>
      <label class="toggle"><span>Erinnerung, wenn die letzte Sicherung zu alt ist</span><select id="bk-remind" aria-label="Erinnerung Sicherung">${[[7, 'nach 7 Tagen'], [14, 'nach 14 Tagen'], [30, 'nach 30 Tagen'], [0, 'aus']].map(([v, l]) => `<option value="${v}"${remindDays() === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
}

actions['bk-file-save'] = () => { markBackup(); download('budget-' + todayISO() + '.json', JSON.stringify(store.makeDocument(), null, 1)); toast('Heruntergeladen.'); rerender.fn(); };
actions['bk-file-restore'] = async () => {
  const f = await pickTextFile(); if (!f) return;
  const { doc, error } = store.parseDocument(f.text);
  if (error) return toast(error, 'err');
  await openRestore(doc, 'Datei «' + f.name + '»');
};
actions['bk-drive-save'] = async (el) => {
  el.disabled = true;
  try { const r = await drive.writeBackup(store.makeDocument()); markBackup(); toast('In Drive gesichert: ' + r.name); rerender.fn(); }
  catch (e) { toast(e.message, 'err'); }
  el.disabled = false;
};
actions['bk-drive-restore'] = async (el) => {
  el.disabled = true;
  try {
    const list = await drive.listBackups();
    if (!list.length) return toast('Im Drive-Ordner gibt es noch keine Sicherung.', 'err');
    const html = `<p class="hint">Neueste zuerst. Tippe auf eine Sicherung.</p><div class="bklist">${list.map((x) => `<button class="btn bkitem" data-id="${esc(x.id)}"><b>${esc(fmtTime(x.modifiedTime))}</b><span>${x.auto ? 'Abgleich-Datei' : esc(x.name)} · ${Math.max(1, Math.round(x.size / 1024))} KB</span></button>`).join('')}</div>`;
    const id = await modal('Sicherungen in Drive', html, (d, close) => d.addEventListener('click', (e) => { const b = e.target.closest('.bkitem'); if (b) close(b.dataset.id); }));
    if (!id) return;
    const item = list.find((x) => x.id === id);
    const text = await drive.remoteRead(id);
    const { doc, error } = store.parseDocument(text);
    if (error) return toast(error, 'err');
    await openRestore(doc, 'Drive-Sicherung vom ' + fmtTime(item.modifiedTime));
  } catch (e) { toast(e.message, 'err'); }
  finally { el.disabled = false; }
};

/** Wiederherstellen: alles ersetzen oder einzelne Unterschiede übernehmen. */
export async function openRestore(doc, source) {
  const bak = store.migrateData(doc.data || doc), cur = store.get();
  const diffs = diffStates(cur, bak);
  const groups = {};
  diffs.forEach((d) => (groups[d.kind] = groups[d.kind] || []).push(d));
  const rows = Object.keys(KIND).filter((k) => groups[k]).map((k) => `<h3 class="sec">${KIND[k]} (${groups[k].length})</h3>` +
    groups[k].map((d) => `<label class="trow bkrow"><input type="checkbox" name="d" value="${esc(d.key)}"><span><b>${esc(d.label)}</b>${d.detail ? '<br><small class="muted">' + esc(d.detail) + '</small>' : ''}</span><em class="chip ${d.op}">${OP[d.op]}</em></label>`).join('')).join('');
  const html = `<p>${esc(source)}: ${bak.accounts.length} Konten, ${bak.transactions.length} Buchungen. Jetzt: ${cur.accounts.length} Konten, ${cur.transactions.length} Buchungen.</p>
    <div class="actions col"><button class="btn danger" data-all="1">Alles durch diese Sicherung ersetzen</button></div>
    ${diffs.length ? `<h2 class="sec">Unterschiede einzeln übernehmen</h2><p class="hint">Wähle aus, was du übernehmen willst. «wiederherstellen» holt Gelöschtes zurück, «entfernen» löscht, was es in der Sicherung nicht gab, «zurücksetzen» stellt den alten Wert her.</p>
    <form id="bkf" novalidate>${rows}<div class="actions"><button class="btn" type="button" data-sel="1">Alle wählen</button><span class="grow"></span><button class="btn primary" type="submit">Ausgewählte übernehmen</button></div></form>` : '<p class="muted">Keine Unterschiede: Der jetzige Stand entspricht dieser Sicherung.</p>'}`;
  const res = await modal('Wiederherstellen', html, (d, close) => {
    d.querySelector('[data-all]').addEventListener('click', () => close({ all: true }));
    const f = d.querySelector('#bkf');
    if (f) {
      d.querySelector('[data-sel]').addEventListener('click', () => f.querySelectorAll('[name=d]').forEach((i) => { i.checked = true; }));
      f.addEventListener('submit', (e) => { e.preventDefault(); const keys = [...f.querySelectorAll('[name=d]:checked')].map((i) => i.value); if (!keys.length) return toast('Nichts ausgewählt.', 'err'); close({ keys }); });
    }
  }, { wide: true });
  if (!res) return false;
  if (res.all) {
    if (!await confirmDialog('Alle Daten auf diesem Gerät durch diese Sicherung ersetzen? Der jetzige Stand wird zwischengespeichert («Vorherigen Stand wiederherstellen»).', 'Ersetzen', { danger: true })) return false;
    await store.replaceState(bak, { reason: 'Vor dem Wiederherstellen' });
    toast('Wiederhergestellt.');
  } else {
    let n = 0;
    try { store.mutate((st) => { n = applyDiff(st, bak, res.keys); }); } catch (e) { toast(e.message, 'err'); return false; }
    toast(n + ' Punkte übernommen.', '', { label: 'Rückgängig', fn: () => store.undo() });
  }
  rerender.fn();
  return true;
}

/** Schalter und Auswahl im Sicherungs-Bereich (von der Einstellungsseite nach dem Zeichnen aufgerufen). */
export function bindBackupCard(root) {
  const a = root.querySelector('#bk-auto'), r = root.querySelector('#bk-remind');
  if (a) a.addEventListener('change', () => setOn(a.checked));
  if (r) r.addEventListener('change', () => setRemindDays(+r.value));
}
