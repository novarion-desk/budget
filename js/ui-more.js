// «Mehr»: Sicherung, Export/Import, Kategorienverwaltung, Demo-Daten.
import { filter } from './ui-tx.js';
import { esc, modal, toast, confirmDialog, choiceDialog, promptDialog, download, pickTextFile } from './dom.js';
import * as store from './store.js';
import * as sync from './sync.js';
import * as drive from './drive.js';
import { addGroup, addCategory, renameGroup, renameCategory, setHidden, moveSort, moveCategoryToGroup, deleteCategory, deleteGroup, categoryUsed, deleteCategoryMoving, emptyState, toggleFavorite } from './model.js';
import { addDefaultCategories, demoState } from './seed.js';
import { monthView } from './model.js';
import { currentMonth } from './format.js';
import { money } from './ui-common.js';
import { todayISO } from './format.js';
import { dueScheduled } from './scheduled.js';
import { goalLabel, openGoalDialog } from './ui-goals.js';
import { actions, nav, rerender, emptyHint, pageHead, listRow, icon, categoryOptions } from './ui-common.js';
import { cloudCardHtml } from './ui-cloud.js';
import { backupCardHtml, bindBackupCard } from './ui-backup.js';
import { aiImportCardHtml } from './ui-aiimport.js';
import { getLang, setLang } from './i18n.js';
import { bankImportCardHtml } from './ui-bankimport.js';
import { aiCardHtml, eodCardHtml } from './ui-ai.js';
import { THEMES, getTheme, setTheme } from './theme.js';

const fmtTime = (iso) => { if (!iso) return 'noch nie'; const d = new Date(iso); return d.toLocaleDateString('de-CH') + ' ' + d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); };

export function driveStatusText() {
  const st = sync.status;
  switch (st.state) {
    case 'off': return 'Nicht verbunden.';
    case 'syncing': return 'Gleiche ab …';
    case 'needsLogin': return 'Verbunden, aber nicht angemeldet. Auf «Mit Drive abgleichen» tippen.';
    case 'attention': return '⚠ ' + st.message;
    case 'error': return '⚠ ' + st.message;
    default: return 'Verbunden. Zuletzt gesichert: ' + fmtTime(sync.lastBackup());
  }
}

export function renderMore(root) {
  const s = store.get();
  const due = dueScheduled(s, todayISO());
  root.innerHTML = `<div class="page">${pageHead({ title: 'Mehr', desc: 'Kategorien, Konten, Geplantes und Import' })}
    <div class="card list">
      ${listRow({ icon: 'buchungen', tone: 'buchungen', title: 'Alle Buchungen', desc: 'Liste, Suche und Filter', act: 'goto-tx' })}
      ${listRow({ icon: 'folder', tone: 'budget', title: 'Kategorien', desc: 'Gruppen, Kategorien und Sparziele verwalten', act: 'goto-categories' })}
      ${listRow({ icon: 'konten', tone: 'konten', title: 'Konten', desc: 'Konten verwalten und Überweisungen', act: 'goto-accounts' })}
      ${listRow({ icon: 'trend', tone: 'konten', title: 'Vermögen', desc: 'Nettovermögen mit Haus, PK, 3. Säule, Hypothek', act: 'goto-wealth' })}
      ${listRow({ icon: 'trend', tone: 'konten', title: 'Depots und Portfolios', desc: 'Aktien und Fonds, Gesamtübersicht', act: 'goto-depots' })}
      ${listRow({ icon: 'calendar', tone: 'buchungen', title: 'Geplante Buchungen', desc: s.scheduled.length ? s.scheduled.length + ' Vorlagen' : 'Miete, Abos, Daueraufträge', value: due.length ? `<span class="badge">${due.length} fällig</span>` : '', act: 'goto-scheduled' })}
      ${listRow({ icon: 'check', tone: 'ok', title: 'Einstellungen', desc: 'KI-Schlüssel, Anmeldung und Abgleich, Sicherung, Darstellung', act: 'goto-settings' })}
      ${listRow({ icon: 'check', tone: 'ok', title: 'Einrichtungsassistent', desc: 'Konten, Startsalden und Verteilung (erneut) durchgehen', act: 'wizard' })}
    </div>
    <h2 class="sec">Von YNAB umsteigen</h2>
    <div class="card"><p class="muted">Einmaliger Import aus «Export Plan» (Plan- und Register-Datei). Mit Vorschau und Kontrolle, nichts wird still überschrieben.</p>
      <div class="actions wrap"><button class="btn" data-act="ynab-import">YNAB-Import …</button></div></div>
    <p class="muted center">Budget · Version 3.43 · ${s.transactions.length} Buchungen</p></div>`;
}

function changeLogHtml() {
  const log = store.changeLog();
  if (!log.length) return '<p class="muted">Seit dem Öffnen der App gibt es noch keine Änderungen.</p>';
  return '<ul class="chglog">' + log.slice(0, 20).map((c) => `<li><span class="chgtxt">${esc(c.label)}<small class="muted"> · ${esc(fmtTime(c.at))}</small></span>${c.canRevert ? `<button class="btn" data-act="chg-revert" data-i="${c.index}">Rückgängig</button>` : ''}</li>`).join('') + '</ul><p class="muted">Eine einzelne Änderung wird zurückgenommen, ohne die späteren zu verlieren. Die Liste gilt, bis die App neu geladen wird.</p>';
}
actions['chg-revert'] = (el) => {
  try { const n = store.revertChange(Number(el.dataset.i)); toast(n + (n === 1 ? ' Punkt' : ' Punkte') + ' zurückgesetzt.'); }
  catch (e) { toast(e.message || 'Das lässt sich nicht mehr zurücksetzen.', 'err'); }
  rerender.fn();
};
export function renderSettings(root) {
  const s = store.get();
  const connected = drive.wasConnected();
  const theme = getTheme();
  root.innerHTML = `<div class="page">${pageHead({ title: 'Einstellungen', desc: 'KI, Konto, Sicherung und Darstellung an einem Ort' })}
    <div class="card"><p class="muted">Lohn-Regel: Wählst du bei einer Einnahme «Lohn», zählt sie immer für den Folgemonat bei «Zu verteilen». «Einnahme» zählt für den laufenden Monat.</p></div>
    ${aiCardHtml()}
    ${eodCardHtml()}
    ${aiImportCardHtml()}
    ${bankImportCardHtml()}
    ${cloudCardHtml()}
    <h2 class="sec">Abgleich über Google Drive (zusätzlich)</h2>
    <div class="card" id="drivecard"><p id="drivestatus">${esc(driveStatusText())}</p>
      <p class="muted">Eine unverschlüsselte JSON-Datei «budget-backup.json» im Drive-Ordner «${esc(drive.folderName)}». Handy und Laptop nutzen dieselbe Datei. Bei einem neueren Stand fragt die App, bevor sie etwas überschreibt.</p>
      <div class="actions wrap"><button class="btn primary" data-act="drive-sync">${connected ? 'Jetzt mit Drive abgleichen' : 'Mit Google Drive verbinden'}</button>${connected ? '<button class="btn" data-act="drive-off">Trennen</button>' : ''}</div></div>
    ${backupCardHtml()}
    <div class="card"><div class="actions wrap"><button class="btn" data-act="restore" id="restore-btn" hidden>Vorherigen Stand wiederherstellen</button></div>
      <p class="muted">Vor einem Import, Ersetzen oder Löschen legt die App den jetzigen Stand zur Sicherheit ab.</p></div>
    <h2 class="sec">Letzte Änderungen</h2>
    <div class="card" id="changelog">${changeLogHtml()}</div>
    <h2 class="sec">Schnell erfassen als Shortcut</h2>
    <div class="card"><p class="muted">Android: App-Symbol lange drücken, dann «Buchung erfassen». iPhone: Kurzbefehle-App → «Website öffnen» mit dem Link unten, als Symbol auf den Home-Bildschirm. Der Link öffnet direkt die Buchungsmaske.</p>
      <div class="actions wrap"><button class="btn" data-act="copy-shortcut">Link kopieren</button></div></div>
    <h2 class="sec">Darstellung</h2>
    <div class="card">
      <div class="actions wrap"><span>Sprache</span><button class="btn${getLang() === 'de' ? ' primary' : ''}" data-act="lang-de">Deutsch</button><button class="btn${getLang() === 'en' ? ' primary' : ''}" data-act="lang-en">English</button></div>
      <div class="seg" role="radiogroup" aria-label="Design">${Object.entries(THEMES).map(([k, v]) => `<label><input type="radio" name="theme" value="${k}"${k === theme ? ' checked' : ''}><span>${v}</span></label>`).join('')}</div>
      <label class="toggle"><span>Alter des Geldes im Budget anzeigen<br><small class="muted">Wie alt die zuletzt ausgegebenen Franken im Schnitt sind</small></span><input type="checkbox" id="showage"${s.settings.showAge !== false ? ' checked' : ''}></label>
      <label class="toggle"><span>Erinnerung «Konten abgleichen»<br><small class="muted">Wie oft du den echten Kontostand mit der App vergleichen willst</small></span><select id="rcmonths" aria-label="Erinnerung Abgleich">${[[3, 'alle 3 Monate'], [6, 'alle 6 Monate'], [12, 'jährlich'], [0, 'aus']].map(([v, l]) => `<option value="${v}"${(s.settings.reconcileMonths == null ? 6 : s.settings.reconcileMonths) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <h2 class="sec">Daten</h2>
    <div class="card"><div class="actions wrap"><button class="btn" data-act="demo">Demo-Daten laden</button><button class="btn danger" data-act="wipe">Alle Daten löschen</button></div></div>
    <p class="muted center">Budget · Version 3.43 · ${s.transactions.length} Buchungen</p></div>`;
  root.querySelectorAll('input[name=theme]').forEach((i) => i.addEventListener('change', () => setTheme(i.value)));
  root.querySelector('#rcmonths').addEventListener('change', (e) => store.mutate((st) => { st.settings.reconcileMonths = +e.target.value; st.settings.reconcileSnooze = ''; }));
  bindBackupCard(root);
  root.querySelector('#showage').addEventListener('change', (e) => store.mutate((st) => { st.settings.showAge = e.target.checked; }));
  store.getSnapshot().then((p) => { const b = root.querySelector('#restore-btn'); if (b && p) { b.hidden = false; b.title = 'Stand vom ' + fmtTime(p.savedAt) + ' (' + p.reason + ')'; } });}

actions['lang-de'] = () => setLang('de');
actions['lang-en'] = () => setLang('en');
actions['goto-categories'] = () => nav.go('#kategorien');
actions['goto-tx'] = () => { Object.assign(filter, { from: '', to: '', ids: null, label: '', tag: '' }); nav.go('#buchungen'); };
actions['goto-settings'] = () => nav.go('#einstellungen');
actions['ynab-import'] = async () => { const { openYnabImport } = await import('./ui-import.js'); if (await openYnabImport()) rerender.fn(); };
actions['c-goal'] = (el) => openGoalDialog(el.dataset.id);
actions['drive-sync'] = async (el) => { el.disabled = true; await sync.connect(); el.disabled = false; rerender.fn(); if (sync.status.state === 'idle') toast('Mit Drive abgeglichen.'); else if (sync.status.state === 'error') toast(sync.status.message, 'err'); };
actions['drive-off'] = async () => { if (await confirmDialog('Die Verbindung zu Drive trennen? Die Datei in Drive bleibt erhalten.', 'Trennen')) { sync.disconnect(); rerender.fn(); } };
actions.export = () => { download('budget-' + todayISO() + '.json', JSON.stringify(store.makeDocument(), null, 1)); toast('Exportiert.'); };
actions.import = async () => {
  const f = await pickTextFile(); if (!f) return;
  const { doc, error } = store.parseDocument(f.text);
  if (error) return toast(error, 'err');
  const d = doc.data;
  if (!await confirmDialog(`Datei «${f.name}» enthält ${d.accounts.length} Konten und ${d.transactions.length} Buchungen.\nAlle aktuellen Daten auf diesem Gerät werden ersetzt (der jetzige Stand wird zwischengespeichert).`, 'Importieren', { danger: true, title: 'Import' })) return;
  await store.replaceState(d, { reason: 'Vor dem Import' }); toast('Importiert.'); rerender.fn();
};
actions.restore = async () => {
  const p = await store.getSnapshot(); if (!p) return;
  if (!await confirmDialog(`Den Stand vom ${fmtTime(p.savedAt)} (${p.reason}) wiederherstellen? Der jetzige Stand wird dabei selbst zwischengespeichert.`, 'Wiederherstellen')) return;
  await store.replaceState(p.data, { reason: 'Vor dem Wiederherstellen' }); toast('Wiederhergestellt.'); rerender.fn();
};
actions.demo = async () => {
  if (!await confirmDialog('Demo-Daten laden? Alle aktuellen Daten werden ersetzt (der jetzige Stand wird zwischengespeichert und lässt sich wiederherstellen).', 'Demo laden', { danger: !store.isEmpty() })) return;
  await store.replaceState(demoState(todayISO()), { reason: 'Vor den Demo-Daten' }); toast('Demo-Daten geladen.'); nav.go('#budget'); rerender.fn();
};
actions.wipe = async () => {
  if (!await confirmDialog('Wirklich ALLE Daten auf diesem Gerät löschen? Der jetzige Stand wird zwischengespeichert. Die Datei in Drive bleibt unverändert, solange du nicht erneut sicherst.', 'Alles löschen', { danger: true, title: 'Alle Daten löschen' })) return;
  await store.replaceState(emptyState(), { reason: 'Vor dem Löschen' }); toast('Alle Daten gelöscht.'); nav.go('#budget'); rerender.fn();
};

// ---------------------------------------------------------------- Kategorien verwalten
export function renderCategories(root) {
  const s = store.get();
  const groups = [...s.groups].sort((a, b) => a.sort - b.sort);
  root.innerHTML = `<div class="page">${pageHead({ title: 'Kategorien', desc: '★ = Favorit: erscheint beim Erfassen als Ein-Tipp-Knopf', back: 'goto-more', actions: '<button class="btn primary" data-act="add-group">+ Gruppe</button>' })}
    ${!groups.length ? emptyHint('Noch keine Kategorien', 'Übernimm die Schweizer Standardliste oder lege Gruppen von Hand an.', 'Standardkategorien übernehmen', 'defaults') : ''}
    ${groups.map((g, gi) => {
      const cats = s.categories.filter((c) => c.groupId === g.id).sort((a, b) => a.sort - b.sort);
      return `<div class="card cat-group${g.hidden ? ' dim' : ''}"><div class="gh"><b>${esc(g.name)}${g.hidden ? ' <small>(ausgeblendet)</small>' : ''}</b>
        <span class="tools"><button class="icon" data-act="g-up" data-id="${g.id}" ${gi === 0 ? 'disabled' : ''} aria-label="Nach oben">↑</button><button class="icon" data-act="g-down" data-id="${g.id}" ${gi === groups.length - 1 ? 'disabled' : ''} aria-label="Nach unten">↓</button>
        <button class="icon" data-act="g-rename" data-id="${g.id}" aria-label="Umbenennen">✎</button><button class="icon" data-act="g-hide" data-id="${g.id}" aria-label="Ein-/Ausblenden">${g.hidden ? '👁' : '🚫'}</button>
        ${cats.length ? '' : `<button class="icon" data-act="g-del" data-id="${g.id}" aria-label="Löschen">🗑</button>`}</span></div>
        ${cats.map((c, ci) => `<div class="cr${c.hidden ? ' dim' : ''}"><span>${esc(c.name)}${c.hidden ? ' <small>(ausgeblendet)</small>' : ''}</span><span class="tools">
          <button class="icon" data-act="c-fav" data-id="${c.id}" aria-label="Favorit (Schnellwahl beim Erfassen)" aria-pressed="${s.settings.favorites.includes(c.id)}">${s.settings.favorites.includes(c.id) ? '★' : '☆'}</button>
          <button class="icon" data-act="c-goal" data-id="${c.id}" aria-label="Sparziel">🎯</button>
          <button class="icon" data-act="c-account" data-id="${c.id}" aria-label="Konto der Kategorie">🏦</button>
          <button class="icon" data-act="c-up" data-id="${c.id}" ${ci === 0 ? 'disabled' : ''} aria-label="Nach oben">↑</button><button class="icon" data-act="c-down" data-id="${c.id}" ${ci === cats.length - 1 ? 'disabled' : ''} aria-label="Nach unten">↓</button>
          <button class="icon" data-act="c-rename" data-id="${c.id}" aria-label="Umbenennen">✎</button><button class="icon" data-act="c-group" data-id="${c.id}" aria-label="In andere Gruppe">⇄</button>
          <button class="icon" data-act="c-hide" data-id="${c.id}" aria-label="Ein-/Ausblenden">${c.hidden ? '👁' : '🚫'}</button>
          <button class="icon" data-act="c-del" data-id="${c.id}" aria-label="Löschen">🗑</button></span></div>${c.goal ? `<div class="goaltag">🎯 Ziel: ${esc(goalLabel(c))}</div>` : ''}${c.accountId && s.accounts.some((a) => a.id === c.accountId) ? `<div class="goaltag">🏦 Konto: ${esc(s.accounts.find((a) => a.id === c.accountId).name)}</div>` : ''}`).join('')}
        <button class="btn small" data-act="add-cat" data-id="${g.id}">+ Kategorie</button></div>`;
    }).join('')}
    ${groups.length ? '<p><button class="btn" data-act="defaults">Standardkategorien ergänzen</button></p>' : ''}</div>`;
}
const attempt = (fn) => { try { store.mutate(fn); } catch (e) { toast(e.message, 'err'); } };
actions['c-fav'] = (el) => attempt((s) => toggleFavorite(s, el.dataset.id));
actions['goto-more'] = () => nav.go('#mehr');
actions.defaults = () => { store.mutate((s) => addDefaultCategories(s)); toast('Standardkategorien ergänzt.'); };
actions['add-group'] = async () => { const n = await promptDialog('Neue Gruppe', 'Name der Gruppe', '', 'Anlegen'); if (n) attempt((s) => addGroup(s, n)); };
actions['add-cat'] = async (el) => { const n = await promptDialog('Neue Kategorie', 'Name der Kategorie', '', 'Anlegen'); if (n) attempt((s) => addCategory(s, el.dataset.id, n)); };
actions['g-rename'] = async (el) => { const g = store.get().groups.find((x) => x.id === el.dataset.id); const n = await promptDialog('Gruppe umbenennen', 'Name', g.name); if (n) attempt((s) => renameGroup(s, g.id, n)); };
actions['c-rename'] = async (el) => { const c = store.get().categories.find((x) => x.id === el.dataset.id); const n = await promptDialog('Kategorie umbenennen', 'Name', c.name); if (n) attempt((s) => renameCategory(s, c.id, n)); };
actions['g-up'] = (el) => attempt((s) => moveSort(s, 'group', el.dataset.id, -1));
actions['g-down'] = (el) => attempt((s) => moveSort(s, 'group', el.dataset.id, 1));
actions['c-up'] = (el) => attempt((s) => moveSort(s, 'cat', el.dataset.id, -1));
actions['c-down'] = (el) => attempt((s) => moveSort(s, 'cat', el.dataset.id, 1));
actions['g-hide'] = (el) => { const g = store.get().groups.find((x) => x.id === el.dataset.id); attempt((s) => setHidden(s, 'group', g.id, !g.hidden)); };
actions['c-hide'] = (el) => { const c = store.get().categories.find((x) => x.id === el.dataset.id); attempt((s) => setHidden(s, 'cat', c.id, !c.hidden)); };
actions['g-del'] = async (el) => { if (await confirmDialog('Diese leere Gruppe löschen?', 'Löschen', { danger: true })) attempt((s) => deleteGroup(s, el.dataset.id)); };
actions['c-del'] = async (el) => {
  const s = store.get(), c = s.categories.find((x) => x.id === el.dataset.id);
  if (!c) return;
  const used = categoryUsed(s, c.id) || s.scheduled.some((x) => x.categoryId === c.id);
  const hasTxn = s.transactions.some((t) => t.categoryId === c.id || (t.splits || []).some((p) => p.categoryId === c.id)) || s.scheduled.some((x) => x.categoryId === c.id);
  if (!hasTxn) {
    const rest = monthView(s, currentMonth()).available[c.id] || 0;
    if (await confirmDialog(`Die Kategorie «${c.name}» löschen?${rest ? ` Die CHF ${money(rest)} gehen zurück in «Zu verteilen».` : ''}`, 'Löschen', { danger: true })) attempt((st) => deleteCategoryMoving(st, c.id, null));
    return;
  }
  const target = await modal(`«${c.name}» löschen`, `<form id="dc"><p>Die Buchungen und geplanten Buchungen von «${esc(c.name)}» wandern in die Kategorie, die du wählst. Was dieser Kategorie zugewiesen war, geht zurück in «Zu verteilen» (jetzt CHF ${money(monthView(s, currentMonth()).available[c.id] || 0)} verfügbar).</p>
    <label class="f"><span>Verschieben nach</span><select name="t"><option value="">Bitte wählen …</option>${categoryOptions(s, '', { income: false }).replace(new RegExp(`<option value="${c.id}"[^>]*>[^<]*</option>`), '')}</select></label>
    <div class="actions"><span class="grow"></span><button class="btn danger" type="submit">Verschieben und löschen</button></div></form>`,
    (d, close) => d.querySelector('#dc').addEventListener('submit', (e) => { e.preventDefault(); const v = d.querySelector('select').value; if (v) close(v); }));
  if (target) attempt((st) => deleteCategoryMoving(st, c.id, target));
};
actions['c-group'] = async (el) => {
  const s = store.get(), c = s.categories.find((x) => x.id === el.dataset.id);
  const gid = await modal('In andere Gruppe verschieben', `<div class="actions col">${[...s.groups].sort((a, b) => a.sort - b.sort).filter((g) => g.id !== c.groupId).map((g) => `<button class="btn" data-v="${g.id}">${esc(g.name)}</button>`).join('')}</div>`,
    (d, close) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) close(b.dataset.v); }));
  if (gid) attempt((st) => moveCategoryToGroup(st, c.id, gid));
};

actions['copy-shortcut'] = async (el) => {
  const url = location.origin + location.pathname + '#neu';
  try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); } catch { toast(url); }
};
