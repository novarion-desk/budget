// Buchungen: Liste mit Filter und Erfassungsdialog (Ausgabe, Einnahme, Überweisung, Split).
import { allTags, hasTag } from './tags.js';
import { hasReceipt, getReceipt, saveReceipt, removeReceipt, shrink } from './receipts.js';
import { esc, modal, toast, confirmDialog, $, $$ } from './dom.js';
import * as store from './store.js';
import { getSubs, addTransaction, addTransfer, updateTransaction, deleteTransaction, getAccount, getTxn, categoryName, favoriteCategories, mainAccount, monthView, futureMatches, applyCategoryToFuture, setGoal, INCOME, PAYCHECK, suggestCategory } from './model.js';
import { parseAmount, amountToInput, formatDate, formatMonth, todayISO, parseDate, monthOf } from './format.js';
import { addScheduled, FREQUENCIES, nextOccurrence } from './scheduled.js';
import { addMonthsToDate, monthDiff, currentMonth, addMonths } from './format.js';
import { actions, money, moneyCls, categoryOptions, accountOptions, listRow, rerender } from './ui-common.js';

// ---------------------------------------------------------------- Liste
export const filter = { q: '', month: '', categoryId: '', accountId: '', type: '', limit: 100, from: '', to: '', ids: null, label: '', tag: '' };

export function filterTxns(s, f) {
  const q = (f.q || '').trim().toLowerCase();
  const list = s.transactions.filter((t) => {
    if (f.accountId && t.accountId !== f.accountId) return false;
    if (f.month && monthOf(t.date) !== f.month) return false;
    if (f.from && t.date < f.from) return false;
    if (f.tag && !hasTag(t, f.tag)) return false;
    if (f.to && t.date > f.to) return false;
    if (f.type === 'out' && !(t.amount < 0 && !t.transferTxnId)) return false;
    if (f.type === 'in' && !(t.amount > 0 && !t.transferTxnId)) return false;
    if (f.type === 'transfer' && !t.transferTxnId) return false;
    if (f.type === 'pending' && !(f.today && t.date > f.today)) return false;
    if (f.categoryId && !(t.categoryId === f.categoryId || (t.splits || []).some((p) => p.categoryId === f.categoryId))) return false;
    if (f.ids && f.ids.length && !(f.ids.includes(t.categoryId) || (t.splits || []).some((p) => f.ids.includes(p.categoryId)))) return false;
    if (q) {
      const cats = (t.splits || []).map((p) => categoryName(s, p.categoryId)).join(' ');
      const hay = (t.payee + ' ' + t.memo + ' ' + categoryName(s, t.categoryId) + ' ' + cats + ' ' + getAccount(s, t.accountId)?.name + ' ' + amountToInput(Math.abs(t.amount)) + ' ' + formatDate(t.date)).toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const idx = new Map(s.transactions.map((t, i) => [t.id, i]));
  return list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : idx.get(b.id) - idx.get(a.id)));
}

function catLabel(s, t) {
  if (t.splits) return 'Split (' + t.splits.length + ')';
  if (t.transferTxnId && !t.categoryId) return 'Überweisung';
  if (t.categoryId === PAYCHECK) return 'Lohn → ' + formatMonth(addMonths(monthOf(t.date), 1));
  if (t.sub && t.categoryId) return categoryName(s, t.categoryId) + ' › ' + t.sub;
  return categoryName(s, t.categoryId) || (getAccount(s, t.accountId)?.onBudget ? '–' : '');
}

export function txListHtml(s, f, { showAccount = true, compact = false } = {}) {
  const all = filterTxns(s, { ...f, today: f.today || todayISO() });
  if (!all.length) return `<div class="empty small"><p>${s.transactions.length ? 'Keine Buchungen für diesen Filter.' : 'Noch keine Buchungen. Mit «Neu» die erste erfassen.'}</p></div>`;
  const rows = all.slice(0, f.limit || 100).map((t) => {
    const acc = showAccount ? (getAccount(s, t.accountId)?.name || '') : '';
    const transfer = !!t.transferTxnId;
    const desc = [formatDate(t.date).slice(0, compact ? 5 : 6) + (compact ? '' : t.date.slice(2, 4)), catLabel(s, t), acc, t.memo].filter(Boolean).map(esc).join(' · ');
    const pending = t.date > todayISO();
    return listRow({ icon: transfer ? 'transfer' : t.amount > 0 ? 'down' : 'up', tone: transfer ? 'konten' : t.amount > 0 ? 'ok' : 'buchungen',
      title: esc(t.payee || (t.kind === 'start' ? 'Startsaldo' : '–')), desc: (pending ? '⏳ vorgemerkt · ' : '') + (t.cleared ? '✓ ' : '') + (hasReceipt(t.id) ? '📎 ' : '') + desc, value: money(t.amount), valueCls: moneyCls(t.amount), act: 'edit-tx', id: t.id, cls: pending ? 'pending' : '' });
  }).join('');
  const more = all.length > (f.limit || 100) ? `<button class="btn" data-act="more-tx">Weitere ${all.length - (f.limit || 100)} anzeigen</button>` : '';
  return `<div class="txlist">${rows}</div>${more}`;
}

/** Filterleiste + Liste. opts.fixedAccount: Konto ist vorgegeben. */
export function txBrowserHtml(s, { fixedAccount = '' } = {}) {
  const months = [...new Set(s.transactions.filter((t) => !fixedAccount || t.accountId === fixedAccount).map((t) => monthOf(t.date)))].sort().reverse();
  const catOpts = categoryOptions(s, filter.categoryId, { extra: [{ value: '', label: 'Alle Kategorien' }], showHidden: true });
  return `<div class="filters">
    <input type="search" id="f-q" placeholder="Suchen (Empfänger, Notiz)" value="${esc(filter.q)}" aria-label="Suchen">
    <select id="f-month" aria-label="Monat"><option value="">Alle Monate</option>${months.map((m) => `<option value="${m}"${m === filter.month ? ' selected' : ''}>${formatMonth(m)}</option>`).join('')}</select>
    <select id="f-cat" aria-label="Kategorie">${catOpts}</select>
    ${allTags(s).length ? `<select id="f-tag" aria-label="Stichwort"><option value="">Alle Stichwörter</option>${allTags(s).map((x) => `<option value="${esc(x.tag)}"${x.tag.toLowerCase() === (filter.tag || '').toLowerCase() ? ' selected' : ''}>#${esc(x.tag)} (${x.count})</option>`).join('')}</select>` : ''}
    <select id="f-type" aria-label="Art"><option value="">Alle Arten</option>${[['out', 'Ausgaben'], ['in', 'Einnahmen'], ['transfer', 'Überweisungen'], ['pending', 'Nur vorgemerkte']].map(([k, l]) => `<option value="${k}"${k === filter.type ? ' selected' : ''}>${l}</option>`).join('')}</select>
    ${fixedAccount ? '' : `<select id="f-acc" aria-label="Konto"><option value="">Alle Konten</option>${accountOptions(s, filter.accountId, { includeClosed: true })}</select>`}
  </div><p class="muted" id="fsum"></p><div id="txlist">${txListHtml(s, { ...filter, accountId: fixedAccount || filter.accountId }, { showAccount: !fixedAccount })}</div>`;
}
export function bindTxBrowser(root, { fixedAccount = '' } = {}) {
  const upd = () => {
    const f = { ...filter, accountId: fixedAccount || filter.accountId, today: todayISO() }, s = store.get();
    $('#txlist', root).innerHTML = txListHtml(s, f, { showAccount: !fixedAccount });
    const active = filter.q || filter.month || filter.categoryId || filter.type || filter.from || filter.to || filter.tag || (filter.ids && filter.ids.length) || (!fixedAccount && filter.accountId);
    const list = active ? filterTxns(s, f) : [];
    const sum = list.reduce((n, t) => n + (t.transferTxnId ? 0 : t.amount), 0);
    const el = $('#fsum', root);
    if (el) el.innerHTML = active ? `${filter.label ? esc(filter.label) + ' · ' : ''}${list.length} Treffer · Summe CHF ${money(sum)} <button class="btn small" id="f-reset">Filter zurücksetzen</button>` : '';
  };
  const on = (id, key, ev = 'input') => { const el = $(id, root); if (el) el.addEventListener(ev, () => { filter[key] = el.value; filter.limit = 100; upd(); }); };
  on('#f-q', 'q'); on('#f-tag', 'tag', 'change'); on('#f-month', 'month', 'change'); on('#f-cat', 'categoryId', 'change'); $('#f-cat', root)?.addEventListener('change', () => { filter.ids = null; filter.label = ''; }); on('#f-acc', 'accountId', 'change'); on('#f-type', 'type', 'change');
  root.addEventListener('click', (e) => {
    if (e.target.id !== 'f-reset') return;
    Object.assign(filter, { q: '', month: '', categoryId: '', accountId: '', type: '', limit: 100, from: '', to: '', ids: null, label: '', tag: '' });
    ['#f-q', '#f-month', '#f-cat', '#f-acc', '#f-type', '#f-tag'].forEach((id) => { const x = $(id, root); if (x) x.value = ''; });
    upd();
  });
  root._updateList = upd; upd();
}
actions['more-tx'] = (el) => { filter.limit += 200; const r = el.closest('#view'); if (r && r._updateList) r._updateList(); };
actions['edit-tx'] = (el) => openTxDialog({ txnId: el.dataset.id });

// ---------------------------------------------------------------- Dialog
function payeeList(s) {
  const set = new Set();
  for (const t of s.transactions) if (t.payee && !t.transferTxnId && t.kind !== 'start') set.add(t.payee);
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}

/** opts: {txnId} zum Bearbeiten, sonst {accountId, type:'out'|'in'|'transfer'} für neue Buchung. Gibt true zurück, wenn gespeichert wurde. */
export async function openTxDialog(opts = {}) {
  const s = store.get();
  if (!s.accounts.some((a) => !a.closed)) { toast('Bitte zuerst ein Konto anlegen (Konten → «Konto hinzufügen»).', 'err'); return false; }
  const editing = opts.txnId ? getTxn(s, opts.txnId) : null;
  // Ausgangswerte
  let type = opts.type || 'out', accountId = opts.accountId || '', toId = '', date = todayISO(), payee = '', memo = '', cat = '', amount = 0, splits = null;
  const openAccounts = s.accounts.filter((a) => !a.closed);
  if (editing) {
    memo = editing.memo; date = editing.date; payee = editing.payee; splits = editing.splits;
    if (editing.transferTxnId) {
      type = 'transfer';
      const other = getTxn(s, editing.transferTxnId);
      const from = editing.amount < 0 ? editing : other, to = editing.amount < 0 ? other : editing;
      accountId = from.accountId; toId = to.accountId; amount = Math.abs(editing.amount);
      cat = from.categoryId || to.categoryId || '';
    } else {
      type = editing.amount < 0 ? 'out' : 'in'; accountId = editing.accountId; amount = Math.abs(editing.amount); cat = editing.categoryId || '';
    }
  } else {
    if (!accountId || !openAccounts.some((a) => a.id === accountId)) accountId = mainAccount(s).id;
    if (type === 'in') cat = INCOME;
  }
  toId = toId || (openAccounts.find((a) => a.id !== accountId) || {}).id || '';

  const html = `<form id="txf" data-autosave autocomplete="off" novalidate>
    ${editing ? '' : '<div class="actions"><button type="button" class="btn small" id="ai-btn">✨ Mit KI ausfüllen</button></div>'}
    <div class="seg" role="radiogroup" aria-label="Art">
      <label><input type="radio" name="type" value="out"><span>Ausgabe</span></label>
      <label><input type="radio" name="type" value="in"><span>Einnahme</span></label>
      <label><input type="radio" name="type" value="transfer"><span>Überweisung</span></label>
    </div>
    <label class="f amt"><span>Betrag (CHF)</span><input name="amount" inputmode="decimal" placeholder="0.00" value="${amount ? esc(amountToInput(amount)) : ''}" required autofocus></label>
    <div id="favbox" hidden><p class="muted favhint">Betrag eintippen, dann auf einen Favoriten tippen: wird sofort gespeichert.</p><div id="chips" class="catchips favbtns" role="group" aria-label="Favoriten-Kategorien"></div></div>
    <label class="f" id="cat-row"><span id="l-cat">Kategorie</span><select name="category"></select></label>
    <label class="f" id="sub-row" hidden><span>Unterpunkt</span><select name="sub"></select></label>
    <p class="muted" id="sugg" hidden></p>
    <label class="f" data-hide="transfer"><span>Empfänger / Zahler</span><input name="payee" list="payees" value="${esc(payee)}" placeholder="z. B. Migros"><datalist id="payees">${payeeList(s).map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
    <label class="f"><span id="l-acc">Konto</span><select name="account">${accountOptions(s, accountId)}</select></label>
    <label class="f" data-show="transfer"><span>Nach</span><select name="to">${accountOptions(s, toId)}</select></label>
    <label class="f"><span>Datum</span><input type="date" name="date" value="${esc(date)}" required></label>
    <p class="muted" id="future" hidden>Zukunftsdatum: wird vorgemerkt und erst an diesem Tag auf dem Konto verbucht.</p>
    ${editing ? '' : `<label class="f" id="repeat-row"><span>Wiederholen</span><select name="repeat"><option value="">Nicht wiederholen</option>${Object.entries(FREQUENCIES).filter(([k]) => k !== 'once').map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>`}
    <label class="chk" id="split-row" data-hide="transfer"><input type="checkbox" name="split"><span>Auf mehrere Kategorien aufteilen (Split)</span></label>
    <div id="splits" class="splits" hidden></div>
    <label class="f"><span>Notiz</span><input name="memo" value="${esc(memo)}" placeholder="Stichwort mit #, z. B. #Ferien"></label>
    <div class="chips" id="tagchips">${allTags(store.get()).slice(0, 8).map((x) => `<button type="button" class="chip" data-tag="${esc(x.tag)}">#${esc(x.tag)}</button>`).join('')}</div>
    ${editing && !editing.transferTxnId ? `<label class="chk"><input type="checkbox" name="cleared" ${editing.cleared ? 'checked' : ''}><span>Abgeglichen (stimmt mit dem Kontoauszug)</span></label>` : ''}
    <div class="rcpt" data-hide="transfer"><div class="actions wrap"><button type="button" class="btn small" id="rc-add">📎 Kassenzettel-Foto</button><button type="button" class="btn small" id="rc-del" hidden>Foto entfernen</button></div><input type="file" id="rc-file" accept="image/*" capture="environment" hidden><img id="rc-img" alt="Kassenzettel" hidden style="max-width:100%;max-height:160px;border-radius:12px;margin-top:8px"><p class="muted" id="rc-note" hidden>Das Foto bleibt nur auf diesem Gerät (nicht in Sicherung und Abgleich).</p></div>
    <p class="err" id="txerr" role="alert" hidden></p>
    <div class="actions">${editing ? '<button type="button" class="btn danger" id="del">Löschen</button>' : ''}<span class="grow"></span>
      ${editing ? '' : '<button type="button" class="btn" id="save-new">Speichern + neue</button>'}<button type="submit" class="btn primary">Speichern</button></div>
  </form>`;

  return modal(editing ? 'Buchung bearbeiten' : 'Neue Buchung', html, (d, close) => {
    const f = d.querySelector('#txf');
    const el = (n) => f.elements[n];
    // Kassenzettel-Foto (nur lokal). Bei einer neuen Buchung wird es nach dem Speichern der ID zugeordnet.
    let rcData = '', rcChanged = false;
    const rcImg = f.querySelector('#rc-img'), rcDel = f.querySelector('#rc-del'), rcNote = f.querySelector('#rc-note');
    const rcShow = () => { rcImg.hidden = !rcData; if (rcData) rcImg.src = rcData; rcDel.hidden = !rcData; rcNote.hidden = !rcData; };
    if (editing && hasReceipt(editing.id)) getReceipt(editing.id).then((u) => { rcData = u; rcShow(); });
    f.querySelector('#rc-add').addEventListener('click', () => f.querySelector('#rc-file').click());
    f.querySelector('#rc-file').addEventListener('change', async (e) => { const fl = e.target.files && e.target.files[0]; e.target.value = ''; if (!fl) return; try { rcData = await shrink(fl); rcChanged = true; rcShow(); } catch { fail('Das Foto konnte nicht gelesen werden.'); } });
    rcDel.addEventListener('click', () => { rcData = ''; rcChanged = true; rcShow(); });
    const rcSave = async (id) => { if (!rcChanged || !id) return; try { if (rcData) await saveReceipt(id, rcData); else await removeReceipt(id); } catch { toast('Das Foto konnte nicht gespeichert werden.', 'err'); } rerender.fn(); };
    f.querySelector('#tagchips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-tag]'); if (!b) return; const m = el('memo'); if (hasTag({ memo: m.value }, b.dataset.tag)) return; m.value = (m.value.trim() + ' #' + b.dataset.tag).trim(); });
    f.querySelector(`input[name=type][value=${type}]`).checked = true;
    let splitRows = splits ? splits.map((p) => ({ categoryId: p.categoryId, amount: Math.abs(p.amount) })) : [{ categoryId: '', amount: 0 }, { categoryId: '', amount: 0 }];
    el('split').checked = !!splits;
    let userPickedCat = !!editing;
    let userPickedAcc = !!editing;
    let showAll = false;
    const chipIds = favoriteCategories(s, todayISO());
    const chipsEl = f.querySelector('#chips');
    const favBox = f.querySelector('#favbox');
    function paintChips() {
      const cur = el('category').value;
      chipsEl.innerHTML = chipIds.map((id) => `<button type="button" class="chip pick${id === cur ? ' on' : ''}" data-cat="${id}" aria-pressed="${id === cur}">${esc(categoryName(s, id))}</button>`).join('');
    }

    const aiBtn = f.querySelector('#ai-btn');
    if (aiBtn) aiBtn.addEventListener('click', async () => {
      const { openAiCapture } = await import('./ui-ai.js');
      const r = await openAiCapture();
      if (!r) return;
      const radio = f.querySelector(`input[name=type][value=${r.type}]`); radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true }));
      el('amount').value = amountToInput(r.amount);
      if (r.payee) el('payee').value = r.payee;
      el('date').value = r.date; el('memo').value = r.memo || '';
      cat = r.categoryId || ''; userPickedCat = true;
      fillCategories();
      if (r.categoryId) el('category').value = r.categoryId;
      layout();
      el('category').dispatchEvent(new Event('change', { bubbles: true }));
      if (r.unknownCategory) toast('Kategorie «' + r.unknownCategory + '» gibt es nicht. Bitte wählen.');
      else if (!r.categoryId) toast('Bitte die Kategorie prüfen.');
    });
    const curType = () => f.querySelector('input[name=type]:checked').value;
    const acc = (id) => getAccount(s, id);
    function cross() { return curType() === 'transfer' && acc(el('account').value)?.onBudget !== acc(el('to').value)?.onBudget; }
    function needsCategory() {
      const t = curType();
      if (t === 'transfer') return cross();
      return !!acc(el('account').value)?.onBudget;
    }
    function fillCategories() {
      const t = curType();
      const keep = el('category').value || cat;
      el('category').innerHTML = '<option value="">Bitte wählen …</option>' + categoryOptions(s, keep, { income: t !== 'out', favorites: t === 'out' ? favoriteCategories(s, todayISO()) : [] });
      if (t === 'in' && !keep) el('category').value = INCOME;
    }
    let subPick = editing && !editing.transferTxnId ? (editing.sub || '') : '';
    function fillSubs() {
      const subs = el('split').checked || curType() === 'transfer' ? [] : getSubs(store.get(), el('category').value);
      const row = f.querySelector('#sub-row');
      row.hidden = !subs.length;
      el('sub').innerHTML = '<option value="">Ohne Unterpunkt</option>' + subs.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
      el('sub').value = subs.includes(subPick) ? subPick : '';
    }
    function futureHint() { f.querySelector('#future').hidden = !(el('date').value > todayISO()); }
    function layout() {
      futureHint();
      const t = curType();
      f.querySelectorAll('[data-show=transfer]').forEach((n) => { n.hidden = t !== 'transfer'; });
      f.querySelectorAll('[data-hide=transfer]').forEach((n) => { n.hidden = t === 'transfer'; });
      f.querySelector('#l-acc').textContent = t === 'transfer' ? 'Von Konto' : 'Konto';
      const isSplit = el('split').checked && t !== 'transfer';
      const rr = f.querySelector('#repeat-row'); if (rr) rr.hidden = isSplit;
      f.querySelector('#split-row').hidden = t === 'transfer' || !acc(el('account').value)?.onBudget;
      const showCat = needsCategory() && !isSplit;
      const useChips = showCat && t === 'out' && chipIds.length > 0;
      favBox.hidden = !useChips;
      if (useChips) paintChips();
      const cv = el('category').value;
      f.querySelector('#cat-row').hidden = !showCat;
      f.querySelector('#l-cat').textContent = t === 'transfer' ? 'Kategorie (Geld verlässt / kommt ins Budget)' : 'Kategorie';
      const sp = f.querySelector('#splits');
      sp.hidden = !(isSplit && needsCategory());
      if (!sp.hidden) renderSplits();
    }
    function renderSplits() {
      const t = curType();
      const sp = f.querySelector('#splits');
      sp.innerHTML = splitRows.map((r, i) => `<div class="srow"><select data-i="${i}" data-k="c"><option value="">Kategorie …</option>${categoryOptions(s, r.categoryId, { income: t !== 'out' })}</select>
        <input data-i="${i}" data-k="a" inputmode="decimal" placeholder="0.00" value="${r.amount ? esc(amountToInput(r.amount)) : ''}" aria-label="Betrag Zeile ${i + 1}">
        <button type="button" class="icon" data-rm="${i}" aria-label="Zeile entfernen"${splitRows.length <= 2 ? ' disabled' : ''}>✕</button></div>`).join('') +
        `<div class="srow foot"><button type="button" class="btn small" id="add-split">+ Zeile</button><span id="split-rest"></span></div>`;
      updateRest();
    }
    function updateRest() {
      const total = parseAmount(el('amount').value);
      const used = splitRows.reduce((n, r) => n + (r.amount || 0), 0);
      const out = f.querySelector('#split-rest');
      if (out) out.textContent = total == null ? '' : 'Rest: ' + money(Math.abs(total) - used);
    }
    f.addEventListener('input', (e) => {
      const i = e.target.dataset.i;
      if (i !== undefined) { const r = splitRows[+i]; if (e.target.dataset.k === 'a') { const v = parseAmount(e.target.value); r.amount = v == null ? 0 : Math.abs(v); updateRest(); } else r.categoryId = e.target.value; return; }
      if (e.target.name === 'amount') updateRest();
      if (e.target.name === 'date') futureHint();
      if (e.target.name === 'payee' && !userPickedCat && curType() !== 'transfer') {
        const sg = suggestCategory(s, e.target.value, { type: curType() });
        const hint = f.querySelector('#sugg');
        if (sg && el('category').querySelector(`option[value="${sg.categoryId}"]`)) {
          el('category').value = sg.categoryId; subPick = ''; fillSubs(); layout();
          hint.textContent = 'Vorschlag aus ' + sg.count + (sg.count === 1 ? ' früherer Buchung' : ' früheren Buchungen'); hint.hidden = false;
        } else hint.hidden = true;
      }
    });
    function syncAccountFromCat() {
      if (userPickedAcc || curType() === 'transfer') return;
      const c = s.categories.find((x) => x.id === el('category').value);
      if (c && c.accountId && acc(c.accountId) && !acc(c.accountId).closed) { el('account').value = c.accountId; layout(); }
    }
    f.addEventListener('change', (e) => {
      if (e.target.name === 'sub') subPick = e.target.value;
      if (e.target.name === 'category') { subPick = ''; fillSubs(); }
      if (e.target.name === 'split') fillSubs();
      if (e.target.name === 'category') syncAccountFromCat();
      if (e.target.name === 'category') { userPickedCat = true; f.querySelector('#sugg').hidden = true; }
      if (e.target.name === 'type' || e.target.name === 'account' || e.target.name === 'to' || e.target.name === 'split') {
        if (e.target.name === 'type') { el('category').value = ''; subPick = ''; fillSubs(); }
        if (e.target.name === 'account') userPickedAcc = true;
        if (e.target.name === 'to' || e.target.name === 'account') { if (el('to').value === el('account').value) { const o = openAccounts.find((a) => a.id !== el('account').value); if (o) el('to').value = o.id; } }
        fillCategories(); layout();
      }
      if (e.target.dataset && e.target.dataset.k === 'c') splitRows[+e.target.dataset.i].categoryId = e.target.value;
    });
    f.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cat]');
      if (chip) { el('category').value = chip.dataset.cat; userPickedCat = true; syncAccountFromCat(); layout(); if (!editing) { const v = parseAmount(el('amount').value); if (v != null && v !== 0) save(false); else { el('amount').focus(); toast('Erst den Betrag eintippen, dann den Favoriten tippen.'); } } return; }
      if (e.target.id === 'add-split') { splitRows.push({ categoryId: '', amount: 0 }); renderSplits(); }
      const rm = e.target.closest('[data-rm]'); if (rm) { splitRows.splice(+rm.dataset.rm, 1); renderSplits(); }
    });
    fillCategories();
    if (cat && el('category').querySelector(`option[value="${cat}"]`)) el('category').value = cat;
    fillSubs();
    layout();
    if (!editing) el('amount').focus();

    const origCat = editing && !editing.transferTxnId ? editing.categoryId : null;
    /** Rückfragen nach dem Speichern: Kategorie für zukünftige Buchungen übernehmen, Sparziel für Zukunftsausgaben anlegen. */
    async function followUps(t, accId, dt, payeeV, abs) {
      const splitOn = el('split').checked, newCat = el('category').value || null;
      if (editing && t !== 'transfer' && !splitOn && origCat && newCat && origCat !== newCat && payeeV.trim()) {
        const m = futureMatches(store.get(), { payee: payeeV, categoryId: origCat, today: todayISO() });
        const n = m.txns.length + m.scheduled.length;
        if (n && await confirmDialog(`Du hast die Kategorie von «${payeeV.trim()}» geändert. Soll das auch für ${n} zukünftige oder vorgemerkte Buchung${n === 1 ? '' : 'en'} von «${payeeV.trim()}» in «${categoryName(store.get(), origCat)}» gelten?`, 'Ja, alle ändern', { cancelLabel: 'Nur diese', title: 'Auch für Zukünftige?' })) {
          store.mutate((st) => applyCategoryToFuture(st, { payee: payeeV, fromCategoryId: origCat, toCategoryId: newCat, today: todayISO() }));
          toast(`${n} Buchung${n === 1 ? '' : 'en'} angepasst.`);
        }
      }
      const st = store.get(), c = newCat && st.categories.find((x) => x.id === newCat);
      if (!editing && t === 'out' && !splitOn && c && acc(accId)?.onBudget && !c.goal && dt.slice(0, 7) > currentMonth()) {
        const left = monthDiff(currentMonth(), dt.slice(0, 7)) + 1, per = Math.ceil(abs / left);
        if (await confirmDialog(`Die Ausgabe liegt in ${left - 1} Monat${left - 1 === 1 ? '' : 'en'} (${formatDate(dt)}). Soll für «${c.name}» ein Sparziel angelegt werden: CHF ${money(abs)} bis ${formatDate(dt)}? Die App rechnet das im Budget automatisch zurück, das sind etwa CHF ${money(per)} pro Monat.`, 'Sparziel anlegen', { cancelLabel: 'Nein, danke', title: 'Auf Monate zurückrechnen?' })) {
          store.mutate((x) => setGoal(x, c.id, { type: 'byDate', amount: abs, dueDate: dt }));
          toast('Sparziel angelegt.');
        }
      }
    }

    function fail(msg) { const p = f.querySelector('#txerr'); p.textContent = msg; p.hidden = false; }
    function save(again) {
      f.querySelector('#txerr').hidden = true;
      const t = curType();
      const amt = parseAmount(el('amount').value);
      const dt = parseDate(el('date').value);
      if (amt == null || amt === 0) return fail('Bitte einen gültigen Betrag eingeben (z. B. 12.50).');
      if (!dt) return fail('Bitte ein gültiges Datum wählen.');
      const abs = Math.abs(amt);
      const accId = el('account').value;
      const memoV = el('memo').value, payeeV = el('payee').value;
      let newId = '';
      try {
        store.mutate((st) => {
          if (t === 'transfer') {
            if (editing) deleteTransaction(st, editing.id);
            addTransfer(st, { fromAccountId: accId, toAccountId: el('to').value, date: dt, amount: abs, memo: memoV, categoryId: cross() ? (el('category').value || null) : null });
            return;
          }
          const signed = t === 'out' ? -abs : abs;
          let sp = null, category = el('category').value || null;
          if (el('split').checked && acc(accId)?.onBudget) {
            sp = splitRows.filter((r) => r.amount || r.categoryId).map((r) => ({ categoryId: r.categoryId || null, amount: t === 'out' ? -r.amount : r.amount }));
            category = null;
          }
          if (!acc(accId)?.onBudget) category = null;
          if (editing && !editing.transferTxnId) { updateTransaction(st, editing.id, { accountId: accId, date: dt, payee: payeeV, memo: memoV, amount: signed, categoryId: category, splits: sp, sub: el('sub').value, cleared: !!(el('cleared') && el('cleared').checked) }); newId = editing.id; }
          else {
            if (editing) deleteTransaction(st, editing.id);
            newId = addTransaction(st, { accountId: accId, date: dt, payee: payeeV, memo: memoV, amount: signed, categoryId: category, splits: sp, sub: el('sub').value }).id;
          }
        });
      } catch (err) { return fail(err.message); }
      rcSave(newId);
      if (!editing && f.elements.repeat && f.elements.repeat.value && !el('split').checked) {
        try { store.mutate((st) => addScheduled(st, { accountId: accId, toAccountId: t === 'transfer' ? el('to').value : null, payee: payeeV, categoryId: el('category').value || null, memo: memoV, amount: t === 'out' ? -abs : abs, frequency: f.elements.repeat.value, nextDate: nextOccurrence(f.elements.repeat.value, dt, +dt.slice(8, 10)) })); }
        catch (err) { return fail('Buchung gespeichert, aber die Wiederholung nicht: ' + err.message); }
      }
      let msg = editing ? 'Gespeichert.' : 'Buchung gespeichert.';
      if (!editing && f.elements.repeat && f.elements.repeat.value && !el('split').checked) msg += ' Wiederholt sich: ' + FREQUENCIES[f.elements.repeat.value].label.toLowerCase() + '.';
      if (t === 'out' && !el('split').checked) {
        const cid = el('category').value, av = cid && acc(accId)?.onBudget ? monthView(store.get(), monthOf(dt)).available[cid] : 0;
        if (av < 0) { toast(`Achtung: «${categoryName(store.get(), cid)}» ist überzogen (${money(av)}).`, 'err'); followUps(t, accId, dt, payeeV, abs).then(finish); return; }
      }
      toast(msg);
      followUps(t, accId, dt, payeeV, abs).then(finish);
      return;
      function finish() {
      if (again) {
        rcData = ''; rcChanged = false; rcShow(); el('amount').value = ''; el('payee').value = ''; el('memo').value = ''; splitRows = [{ categoryId: '', amount: 0 }, { categoryId: '', amount: 0 }];
        el('split').checked = false; userPickedCat = false; if (f.elements.repeat) f.elements.repeat.value = ''; layout(); el('amount').focus();
      } else close(true);
      }
    }
    f.addEventListener('submit', (e) => { e.preventDefault(); save(false); });
    const sn = d.querySelector('#save-new'); if (sn) sn.addEventListener('click', () => save(true));
    const del = d.querySelector('#del');
    if (del) del.addEventListener('click', async () => {
      const isT = !!editing.transferTxnId;
      if (!await confirmDialog(isT ? 'Diese Überweisung (beide Seiten) löschen?' : 'Diese Buchung löschen?', 'Löschen', { danger: true, title: 'Löschen' })) return;
      store.mutate((st) => deleteTransaction(st, editing.id));
      toast('Gelöscht.', '', { label: 'Rückgängig', fn: () => store.undo() }); close(true);
    });
  }, { wide: false });
}
