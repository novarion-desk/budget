// Konten: Übersicht, Kontoansicht mit Buchungen, Alle Buchungen, Konto anlegen/bearbeiten.
import { esc, modal, toast, confirmDialog } from './dom.js';
import * as store from './store.js';
import { addAccount, updateAccount, addStartBalance, accountBalance, pendingTotal, mainAccount, setMainAccount, getAccount, ACCOUNT_TYPES } from './model.js';
import { parseAmount, todayISO } from './format.js';
import { actions, money, moneyCls, emptyHint, typeLabel, nav, rerender, pageHead, listRow } from './ui-common.js';
import { filter, txBrowserHtml, bindTxBrowser, openTxDialog } from './ui-tx.js';

const ACC_ICON = { checking: 'konten', savings: 'trend', cash: 'wallet' };
function accRow(s, a) {
  const today = todayISO(), bal = accountBalance(s, a.id, today), pend = pendingTotal(s, a.id, today);
  const isMain = !a.closed && mainAccount(s)?.id === a.id;
  return listRow({ icon: ACC_ICON[a.type] || 'konten', tone: 'konten', title: esc(a.name) + (isMain ? ' <span class="badge-main">★ Hauptkonto</span>' : ''), desc: typeLabel(a.type) + (a.closed ? ' · geschlossen' : '') + (pend ? ' · vorgemerkt ' + money(pend) : ''), value: money(bal), valueCls: moneyCls(bal), act: 'open-account', id: a.id });
}

export function renderAccounts(root) {
  const s = store.get();
  const on = s.accounts.filter((a) => a.onBudget && !a.closed), off = s.accounts.filter((a) => !a.onBudget && !a.closed), closed = s.accounts.filter((a) => a.closed);
  const today = todayISO(), sum = (l) => l.reduce((n, a) => n + accountBalance(s, a.id, today), 0);
  const open = s.accounts.filter((a) => !a.closed), total = sum(open);
  root.innerHTML = `<div class="page">${pageHead({ title: 'Konten', desc: 'Wo dein Geld liegt', actions: '<button class="btn primary" data-act="add-account">+ Konto</button>' })}
    ${!s.accounts.length ? emptyHint('Noch keine Konten', 'Lege dein erstes Konto an, zum Beispiel «Privat» (Girokonto), «Sparen» oder «Bargeld».', 'Einrichtung starten', 'wizard') : ''}
    ${open.length > 1 ? `<div class="card bal"><span>Gesamt aller Konten</span><b class="${moneyCls(total)}">CHF ${money(total)}</b></div>` : ''}
    ${on.length ? `<h2 class="sec">Im Budget <span>CHF ${money(sum(on))}</span></h2><div class="card list">${on.map((a) => accRow(s, a)).join('')}</div>` : ''}
    ${off.length ? `<h2 class="sec">Ausserhalb des Budgets <span>CHF ${money(sum(off))}</span></h2><div class="card list">${off.map((a) => accRow(s, a)).join('')}</div>` : ''}
    ${closed.length ? `<h2 class="sec">Geschlossen</h2><div class="card list">${closed.map((a) => accRow(s, a)).join('')}</div>` : ''}
    ${s.accounts.length ? '<p><button class="btn" data-act="goto-all">Alle Buchungen</button> <button class="btn" data-act="new-transfer">Überweisung erfassen</button></p>' : ''}</div>`;
}

export function renderAccount(root, id) {
  const s = store.get();
  const a = getAccount(s, id);
  if (!a) { root.innerHTML = `<div class="page">${emptyHint('Konto nicht gefunden', '', 'Zu den Konten', 'goto-accounts')}</div>`; return; }
  root.innerHTML = `<div class="page">${pageHead({ title: a.name, desc: esc(typeLabel(a.type)) + (a.onBudget ? ' · im Budget' : ' · ausserhalb des Budgets'), back: 'goto-accounts', actions: `<button class="btn" data-act="edit-account" data-id="${a.id}">Bearbeiten</button>` })}
    <div class="card bal"><span>Kontostand${a.closed ? ' · geschlossen' : ''}</span><b class="${moneyCls(accountBalance(s, a.id, todayISO()))}">CHF ${money(accountBalance(s, a.id, todayISO()))}</b></div>
    ${pendingTotal(s, a.id, todayISO()) ? `<p class="muted">Vorgemerkt (Zukunft): CHF ${money(pendingTotal(s, a.id, todayISO()))}. Wird am jeweiligen Datum verbucht.</p>` : ''}
    <p><button class="btn primary" data-act="new-tx" data-acc="${a.id}">+ Buchung</button> <button class="btn" data-act="new-transfer" data-acc="${a.id}">Überweisung</button></p>
    ${txBrowserHtml(s, { fixedAccount: a.id })}</div>`;
  bindTxBrowser(root, { fixedAccount: a.id });
}

export function renderAllTx(root) {
  const s = store.get();
  root.innerHTML = `<div class="page">${pageHead({ title: 'Buchungen', desc: 'Alle Ein- und Ausgaben, mit Suche und Filter', actions: '<button class="btn small" data-act="ai-search">✨ KI-Suche</button><button class="btn primary" data-act="new-tx">+ Buchung</button>' })}${txBrowserHtml(s)}</div>`;
  bindTxBrowser(root);
}

// ---- Aktionen
actions['open-account'] = (el) => nav.go('#konto/' + el.dataset.id);
actions['goto-accounts'] = () => nav.go('#konten');
actions['goto-all'] = () => { filter.accountId = ''; nav.go('#buchungen'); };
actions['new-tx'] = (el) => openTxDialog({ accountId: el.dataset.acc, type: 'out' });
actions['new-transfer'] = (el) => openTxDialog({ accountId: el.dataset.acc, type: 'transfer' });
actions['add-account'] = () => openAccountDialog();
actions['edit-account'] = (el) => openAccountDialog(el.dataset.id);

/** Konto anlegen oder bearbeiten. */
export function openAccountDialog(id) {
  const s = store.get();
  const a = id ? getAccount(s, id) : null;
  const hasTx = a && s.transactions.some((t) => t.accountId === a.id);
  const html = `<form id="af" data-autosave novalidate>
    <label class="f"><span>Name</span><input name="name" value="${esc(a ? a.name : '')}" placeholder="z. B. Privat" required autofocus></label>
    <label class="f"><span>Typ</span><select name="type">${Object.entries(ACCOUNT_TYPES).map(([k, v]) => `<option value="${k}"${a && a.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" name="onBudget" ${!a || a.onBudget ? 'checked' : ''} ${hasTx ? 'disabled' : ''}><span>Im Budget (Geld auf diesem Konto wird verteilt)${hasTx ? ' – nicht mehr änderbar, da Buchungen vorhanden sind' : ''}</span></label>
    ${!a || !a.closed ? `<label class="chk"><input type="checkbox" name="main" ${a && mainAccount(s)?.id === a.id ? 'checked' : ''}><span>Hauptkonto (wird beim Erfassen vorgewählt)</span></label>` : ''}
    ${a ? '' : '<label class="f"><span>Aktueller Kontostand (CHF)</span><input name="balance" inputmode="decimal" placeholder="0.00"></label><p class="muted">Wird als «Startsaldo» von heute gebucht.</p>'}
    <p class="err" id="aferr" hidden></p>
    <div class="actions">${a ? `<button type="button" class="btn" id="close-acc">${a.closed ? 'Wieder öffnen' : 'Konto schliessen'}</button>` : ''}<span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  return modal(a ? 'Konto bearbeiten' : 'Konto hinzufügen', html, (d, close) => {
    const f = d.querySelector('#af');
    const err = (t) => { const p = d.querySelector('#aferr'); p.textContent = t; p.hidden = false; };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      let bal = 0;
      if (f.elements.balance && f.elements.balance.value.trim()) { bal = parseAmount(f.elements.balance.value); if (bal == null) return err('Ungültiger Kontostand.'); }
      try {
        store.mutate((st) => {
          if (a) updateAccount(st, a.id, { name: f.elements.name.value, type: f.elements.type.value, ...(hasTx ? {} : { onBudget: f.elements.onBudget.checked }) });
          else { const n = addAccount(st, { name: f.elements.name.value, type: f.elements.type.value, onBudget: f.elements.onBudget.checked }); if (bal) addStartBalance(st, n.id, bal, todayISO()); if (f.elements.main && f.elements.main.checked) setMainAccount(st, n.id); return; }
          if (f.elements.main && f.elements.main.checked) setMainAccount(st, a.id);
        });
      } catch (x) { return err(x.message); }
      toast('Gespeichert.'); close(true);
    });
    const c = d.querySelector('#close-acc');
    if (c) c.addEventListener('click', async () => {
      const bal = accountBalance(store.get(), a.id);
      if (!a.closed && bal !== 0 && !await confirmDialog(`Das Konto hat noch CHF ${money(bal)}. Trotzdem schliessen? Es wird nicht mehr zur Auswahl angeboten, die Buchungen bleiben erhalten.`, 'Schliessen', { title: 'Konto schliessen' })) return;
      store.mutate((st) => updateAccount(st, a.id, { closed: !a.closed })); toast(a.closed ? 'Konto geöffnet.' : 'Konto geschlossen.'); close(true);
    });
  });
}
