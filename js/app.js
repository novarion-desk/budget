// Start der App: Routing, Navigation, Neuzeichnen, Synchronisation.
import { initI18n } from './i18n.js';
import * as store from './store.js';
import { recurringPending, applyRecurring } from './model.js';
import { addMonths, currentMonth } from './format.js';
import * as sync from './sync.js';
import * as drive from './drive.js';
import { $, $$, toast, choiceDialog, download } from './dom.js';
import { actions, rerender, nav, focusNext } from './ui-common.js';
import { renderBudget, bindBudgetInputs, bindSwipe } from './ui-budget.js';
import { renderAccounts, renderAccount, renderAllTx } from './ui-accounts.js';
import { renderMore, renderSettings, renderCategories, driveStatusText } from './ui-more.js';
import { openTxDialog } from './ui-tx.js';
import { renderDepots } from './ui-depots.js';
import { renderWealth, renderHouse } from './ui-wealth.js';
import { loadReceipts } from './receipts.js';
import { openWizard } from './wizard.js';
import { renderScheduled, maybePromptDue } from './ui-scheduled.js';
import { renderReports } from './ui-reports.js';
import { applyTheme } from './theme.js';
import * as cloud from './cloud.js';
import { showGate, hideGate, hasLoginHint } from './ui-cloud.js';

applyTheme();
const view = $('#view');

function route() {
  const h = location.hash.replace(/^#/, '') || 'budget';
  const [name, arg] = h.split('/');
  return { name, arg };
}

let lastRoute = '';
function render() {
  const { name, arg } = route();
  const keep = document.activeElement && view.contains(document.activeElement) ? document.activeElement.dataset.fk : '';
  const rkey = name + '/' + (arg || '');
  const scroll = rkey === lastRoute ? window.scrollY : 0; lastRoute = rkey;
  const paneScroll = view.querySelector('.pane.budget')?.scrollTop || 0;
  const fn = { budget: renderBudget, konten: renderAccounts, konto: (r) => renderAccount(r, arg), buchungen: renderAllTx, mehr: renderMore, einstellungen: renderSettings, kategorien: renderCategories, geplant: renderScheduled, berichte: renderReports, depots: renderDepots, vermoegen: renderWealth, haus: renderHouse }[name] || renderBudget;
  view.className = 'view v-' + (name in { budget: 1, konten: 1, konto: 1, buchungen: 1, mehr: 1, einstellungen: 1, kategorien: 1, geplant: 1, berichte: 1, depots: 1, vermoegen: 1, haus: 1 } ? name : 'budget');
  view.innerHTML = ''; view._updateList = null;
  fn(view);
  const active = { budget: 'budget', konten: 'konten', konto: 'konten', buchungen: 'buchungen', berichte: 'berichte', mehr: 'mehr', einstellungen: 'mehr', kategorien: 'mehr', geplant: 'mehr', depots: 'konten', vermoegen: 'konten', haus: 'konten' }[name] || 'budget';
  document.body.dataset.area = active;
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === active));
  const fk = focusNext.key || keep; focusNext.key = '';
  if (fk) { const el = view.querySelector(`[data-fk="${fk}"]`); if (el) { el.focus(); if (el.select) el.select(); } }
  window.scrollTo(0, scroll);
  const p = view.querySelector('.pane.budget'); if (p) p.scrollTop = paneScroll;
  updateBadge();
}
rerender.fn = render;
nav.go = (h) => { if (location.hash === h) render(); else location.hash = h; };

function updateBadge() {
  const st = sync.status;
  const map = { off: ['☁︎', 'Drive: nicht verbunden', ''], idle: ['☁︎✓', 'Drive: gesichert', 'ok'], syncing: ['☁︎…', 'Drive: gleiche ab', ''], error: ['☁︎!', 'Drive: ' + st.message, 'bad'], attention: ['☁︎!', 'Drive: ' + st.message, 'warn'], needsLogin: ['☁︎?', 'Drive: Anmeldung nötig', 'warn'] };
  let [txt, title, cls] = map[st.state] || map.off;
  if (cloud.configured) {
    const cs = cloud.status, cmap = { idle: ['☁︎✓', 'Cloud: abgeglichen', 'ok'], syncing: ['☁︎…', 'Cloud: gleiche ab', ''], error: ['☁︎!', 'Cloud: ' + cs.message, 'bad'], attention: ['☁︎!', 'Cloud: ' + cs.message, 'warn'], nohousehold: ['☁︎?', 'Cloud: Haushalt fehlt', 'warn'], signedout: ['☁︎?', 'Cloud: nicht angemeldet', 'warn'] };
    if (cmap[cs.state]) [txt, title, cls] = cmap[cs.state];
  }
  $$('.syncbadge').forEach((b) => { b.textContent = txt; b.title = title; b.className = 'syncbadge ' + cls; b.setAttribute('aria-label', title); });
  const ds = $('#drivestatus'); if (ds) ds.textContent = driveStatusText();
}

// ---- Ereignisse
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.closest('dialog.modal') && !el.closest('#view')) return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
window.addEventListener('hashchange', render);
bindBudgetInputs(view);
bindSwipe(view);
actions.undo = () => { const r = store.undo(); if (r) toast('Rückgängig: ' + r); else toast('Nichts zum Rückgängigmachen.'); };
actions.redo = () => { const r = store.redo(); if (r) toast('Wiederholt: ' + r); else toast('Nichts zu wiederholen.'); };
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); actions.redo(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); actions.undo(); }
});
actions['new-tx-global'] = () => openTxDialog({ type: 'out' });
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); openTxDialog({ type: 'out' }); }
});

// ---- Synchronisation
const fmtTime = (iso) => { if (!iso || iso < '2001') return 'unbekannt'; const d = new Date(iso); return d.toLocaleDateString('de-CH') + ' ' + d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); };
sync.setHooks({
  async decide(kind, { remoteStamp, localStamp, source = 'Google Drive' }) {
    for (;;) {
      const conflict = kind === 'conflict';
      const text = conflict
        ? `Auf diesem Gerät und in ${source} wurden Daten geändert.\nDort: ${fmtTime(remoteStamp)}\nDieses Gerät: ${fmtTime(localStamp)}\nWelcher Stand soll gelten? Der andere wird überschrieben.`
        : `In ${source} liegt ein neuerer Stand (${fmtTime(remoteStamp)}) als auf diesem Gerät (${fmtTime(localStamp)}). Jetzt laden?`;
      const c = await choiceDialog(conflict ? 'Konflikt bei der Sicherung' : 'Neuere Version in Drive', text, [
        { value: 'download', label: 'Stand aus Drive laden', kind: 'primary' },
        ...(conflict ? [{ value: 'upload', label: 'Diesen Stand nach Drive sichern (Drive wird überschrieben)', kind: 'danger' }, { value: 'export', label: 'Erst diesen Stand als Datei exportieren' }] : []),
        { value: 'later', label: 'Später entscheiden' }]);
      if (c === 'export') { download('budget-lokal-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(store.makeDocument(), null, 1)); continue; }
      return c === 'download' || c === 'upload' ? c : 'later';
    }
  }
});
sync.onStatus(updateBadge);
cloud.setHooks({ decide: (kind, info) => sync.decideHook(kind, info) });
cloud.onStatus((st) => {
  if (st.state === 'signedout') showGate();
  else {
    hideGate();
    // Ohne Haushalt kein Pop-up: die App läuft lokal weiter, den Haushalt legt man unter Mehr → Anmeldung und Abgleich an
    if (st.state === 'idle' || st.state === 'error' || st.state === 'nohousehold') maybeWizard();
  }
  updateBadge(); if (document.getElementById('cloudstatus')) render();
});
store.onChange(() => sync.scheduleUpload());
let lastCheck = 0;
function maybeCheck(force) {
  if (!drive.wasConnected() || document.hidden) return;
  if (!force && Date.now() - lastCheck < 30000) return;
  lastCheck = Date.now();
  sync.check({ interactive: false }).then(render);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); else { maybeCheck(false); maybePromptDue(); } });
window.addEventListener('online', () => maybeCheck(true));
window.addEventListener('pagehide', () => store.flush());

// Einrichtungsassistent nur bei leerem Gerät, und mit Cloud erst nach dem ersten Abgleich (sonst würde er vor dem Laden der Daten aufgehen)
function maybeWizard() {
  if (!store.get().settings.wizardDone && store.isEmpty() && !document.querySelector('dialog[open]') && !document.getElementById('gate')) openWizard();
}
// Shortcut: «…/#neu» (App-Symbol lang drücken, Lesezeichen oder iOS-Kurzbefehl) öffnet gleich «Buchung erfassen»
function shortcutNew() {
  if (location.hash !== '#neu') return;
  history.replaceState(null, '', location.pathname + location.search + '#budget');
  render();
  if (!document.getElementById('gate') && store.get().accounts.some((a) => !a.closed)) openTxDialog({ type: 'out' });
}
window.addEventListener('hashchange', shortcutNew);
// ---- Start
(async function start() {
  await store.init();
  { const nm = addMonths(currentMonth(), 1); if (recurringPending(store.get(), nm)) store.mutate((st) => applyRecurring(st, nm)); }
  store.subscribe(render);
  loadReceipts().then(() => { if (/^#(buchungen|konto)/.test(location.hash)) render(); });
  if (cloud.configured && !hasLoginHint()) showGate();
  render();
  cloud.init();
  if ('serviceWorker' in navigator) {
    // Neue Version sofort übernehmen: nach dem Wechsel auf einen neuen Service Worker einmal neu laden
    const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
  if (!cloud.configured) maybeWizard();
  maybeCheck(true);
  maybePromptDue();
  shortcutNew();
})();

initI18n();
