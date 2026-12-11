// Geplante Buchungen: Übersicht mit nächsten Terminen, Erfassungsmaske (auch zum schnellen Abtippen der YNAB-Liste),
// Prüfung fälliger Termine beim Öffnen der App, Import aus dem YNAB-API-JSON.
import { esc, modal, toast, confirmDialog, pickTextFile, $ } from './dom.js';
import * as store from './store.js';
import { getAccount, categoryName, INCOME, isIncome } from './model.js';
import {
  FREQUENCIES, addScheduled, updateScheduled, deleteScheduled, skipScheduled, postScheduled, getScheduled, dueScheduled, upcomingScheduled
} from './scheduled.js';
import { parseYnabScheduled, importScheduled } from './ynab.js';
import { parseAmount, amountToInput, formatDate, todayISO, addDays } from './format.js';
import { actions, money, moneyCls, categoryOptions, accountOptions, emptyHint, nav, rerender, pageHead, listRow } from './ui-common.js';

// ---------------------------------------------------------------- Anzeige
function title(s, x) {
  if (x.toAccountId) return 'Überweisung: ' + (getAccount(s, x.toAccountId)?.name || '?');
  return x.payee || '–';
}
function sub(s, x) {
  const acc = getAccount(s, x.accountId)?.name || '';
  const cat = x.toAccountId ? '' : (categoryName(s, x.categoryId) || (getAccount(s, x.accountId)?.onBudget ? 'Kategorie fehlt' : ''));
  return [cat, acc].filter(Boolean).join(' · ');
}
const amountOf = (x) => x.amount;

function rowHtml(s, x, date, { overdue = false, extra = '' } = {}) {
  const missing = !x.toAccountId && !x.categoryId && getAccount(s, x.accountId)?.onBudget;
  const parts = [formatDate(date).slice(0, 5), FREQUENCIES[x.frequency].label, sub(s, x)].filter(Boolean).map(esc);
  if (missing) parts[parts.length - 1] = `<span class="neg">${parts[parts.length - 1]}</span>`;
  if (overdue) parts.unshift('<span class="gwarn">fällig</span>');
  return listRow({ icon: x.toAccountId ? 'transfer' : 'calendar', tone: overdue ? 'warn' : 'buchungen', title: esc(title(s, x)), desc: parts.join(' · ') + extra,
    value: money(amountOf(x)), valueCls: x.toAccountId ? 'zero' : moneyCls(amountOf(x)), act: 'edit-sched', id: x.id });
}

export function renderScheduled(root) {
  const s = store.get();
  const today = todayISO();
  const due = dueScheduled(s, today);
  const up = upcomingScheduled(s, today, addDays(today, 60), 60);
  const all = [...s.scheduled].sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0));
  root.innerHTML = `<div class="page">${pageHead({ title: 'Geplante Buchungen', desc: 'Miete, Abos und Daueraufträge', back: 'goto-more', actions: '<button class="btn primary" data-act="new-sched">+ Neu</button>' })}
    ${due.length ? `<button class="banner" data-act="open-due">${due.length === 1 ? '1 Buchung ist' : due.length + ' Buchungen sind'} fällig. Jetzt prüfen</button>` : ''}
    ${!s.accounts.length ? emptyHint('Noch keine Konten', 'Lege zuerst ein Konto an.', 'Einrichtung starten', 'wizard') : !s.scheduled.length ? `<div class="card"><p><b>Noch nichts geplant.</b> Miete, Krankenkasse, Abos und Daueraufträge legst du hier einmal an. Wenn ein Termin fällig ist, schlägt dir die App die Buchung beim Öffnen vor.</p>
      <p class="muted">Kommst du von YNAB? Die Liste «Scheduled» ist nicht im Export. Tippe sie mit der Schnellerfassung ab (mehrere hintereinander, ohne Dialogwechsel).</p></div>` : ''}
    <div class="actions wrap"><button class="btn" data-act="quick-sched">Schnellerfassung (YNAB-Liste abtippen)</button><button class="btn" data-act="import-sched-json">Aus YNAB-JSON laden …</button></div>
    ${up.length ? `<h2 class="sec">Nächste 60 Tage</h2><div class="card list">${up.map((e) => rowHtml(s, s.scheduled.find((x) => x.id === e.id), e.date, { overdue: e.overdue })).join('')}</div>` : ''}
    ${all.length ? `<h2 class="sec">Alle Vorlagen <span>${all.length}</span></h2><div class="card list">${all.map((x) => rowHtml(s, x, x.nextDate, { overdue: x.nextDate <= today })).join('')}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- Erfassen / Bearbeiten
function lastCategoryByPayee(s) {
  const m = new Map();
  for (const t of s.transactions) if (t.payee && t.categoryId && t.categoryId !== INCOME && !t.transferTxnId) m.set(t.payee.toLowerCase(), t.categoryId);
  for (const x of s.scheduled) if (x.payee && x.categoryId && x.categoryId !== INCOME) m.set(x.payee.toLowerCase(), x.categoryId);
  return m;
}
function payeeList(s) {
  const set = new Set();
  for (const t of s.transactions) if (t.payee && !t.transferTxnId && t.kind !== 'start') set.add(t.payee);
  for (const x of s.scheduled) if (x.payee) set.add(x.payee);
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}

/** opts: {id} bearbeiten, {quick:true} mehrere hintereinander erfassen. */
export function openScheduledDialog(opts = {}) {
  const s = store.get();
  const open = s.accounts.filter((a) => !a.closed);
  if (!open.length) { toast('Bitte zuerst ein Konto anlegen.', 'err'); return Promise.resolve(false); }
  const x = opts.id ? getScheduled(s, opts.id) : null;
  const quick = !!opts.quick && !x;
  let type = x ? (x.toAccountId ? 'transfer' : x.amount < 0 ? 'out' : 'in') : 'out';
  const accountId = x ? x.accountId : (open.find((a) => a.onBudget) || open[0]).id;
  const toId = x?.toAccountId || (open.find((a) => a.id !== accountId) || {}).id || '';
  const payeeCat = lastCategoryByPayee(s);
  const html = `<form id="sf" data-autosave autocomplete="off" novalidate>
    ${quick ? '<p class="muted">Erfasse die Liste aus YNAB (Ansicht «Scheduled») Eintrag für Eintrag. Mit «Speichern + nächste» bleibt das Fenster offen, Konto, Rhythmus und Datum bleiben stehen.</p>' : ''}
    <div class="seg" role="radiogroup" aria-label="Art">
      <label><input type="radio" name="type" value="out"><span>Ausgabe</span></label>
      <label><input type="radio" name="type" value="in"><span>Einnahme</span></label>
      <label><input type="radio" name="type" value="transfer"><span>Überweisung</span></label>
    </div>
    <label class="f"><span id="l-acc">Konto</span><select name="account">${accountOptions(s, accountId)}</select></label>
    <label class="f" data-show="transfer"><span>Nach</span><select name="to">${accountOptions(s, toId)}</select></label>
    <label class="f" data-hide="transfer"><span>Empfänger / Zahler</span><input name="payee" list="spayees" value="${esc(x?.payee || '')}" placeholder="z. B. Vermieter"><datalist id="spayees">${payeeList(s).map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
    <label class="f" id="cat-row"><span id="l-cat">Kategorie</span><select name="category"></select></label>
    <label class="f"><span>Betrag (CHF)</span><input name="amount" inputmode="decimal" placeholder="0.00" value="${x ? esc(amountToInput(Math.abs(x.amount))) : ''}"></label>
    <label class="f"><span>Rhythmus</span><select name="freq">${Object.entries(FREQUENCIES).map(([k, v]) => `<option value="${k}"${(x ? x.frequency : 'monthly') === k ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label class="f"><span>Nächster Termin</span><input type="date" name="date" value="${esc(x ? x.nextDate : todayISO())}"></label>
    <label class="f"><span>Notiz</span><input name="memo" value="${esc(x?.memo || '')}"></label>
    <p class="err" id="sferr" role="alert" hidden></p>
    ${quick ? '<div id="added" class="added" hidden></div>' : ''}
    <div class="actions">${x ? '<button type="button" class="btn danger" id="sdel">Löschen</button>' : ''}<span class="grow"></span>
      ${x ? '' : '<button type="button" class="btn" id="save-new">Speichern + nächste</button>'}<button type="submit" class="btn primary">${quick ? 'Fertig' : 'Speichern'}</button></div>
  </form>`;
  return modal(x ? 'Geplante Buchung bearbeiten' : quick ? 'Schnellerfassung' : 'Neue geplante Buchung', html, (d, close) => {
    const f = d.querySelector('#sf');
    const el = (n) => f.elements[n];
    f.querySelector(`input[name=type][value=${type}]`).checked = true;
    const curType = () => f.querySelector('input[name=type]:checked').value;
    const acc = (id) => getAccount(s, id);
    const needsCategory = () => (curType() === 'transfer' ? acc(el('account').value)?.onBudget !== acc(el('to').value)?.onBudget : !!acc(el('account').value)?.onBudget);
    let userPicked = !!x, added = [], savedAny = false;
    function fillCategories(keep) {
      const t = curType();
      const sel = keep ?? el('category').value;
      el('category').innerHTML = '<option value="">Bitte wählen …</option>' + categoryOptions(s, sel, { income: t !== 'out' });
      if (t === 'in' && !sel) el('category').value = INCOME;
    }
    function layout() {
      const t = curType();
      f.querySelectorAll('[data-show=transfer]').forEach((n) => { n.hidden = t !== 'transfer'; });
      f.querySelectorAll('[data-hide=transfer]').forEach((n) => { n.hidden = t === 'transfer'; });
      f.querySelector('#l-acc').textContent = t === 'transfer' ? 'Von Konto' : 'Konto';
      f.querySelector('#cat-row').hidden = !needsCategory();
    }
    f.addEventListener('change', (e) => {
      if (e.target.name === 'category') userPicked = true;
      if (['type', 'account', 'to'].includes(e.target.name)) {
        if (e.target.name === 'type') el('category').value = '';
        if (el('to').value === el('account').value) { const o = open.find((a) => a.id !== el('account').value); if (o) el('to').value = o.id; }
        fillCategories(); layout();
      }
    });
    f.addEventListener('input', (e) => {
      if (e.target.name === 'payee' && !userPicked && curType() === 'out') {
        const c = payeeCat.get(e.target.value.trim().toLowerCase());
        if (c && el('category').querySelector(`option[value="${c}"]`)) el('category').value = c;
      }
    });
    fillCategories(x?.categoryId || '');
    if (x?.categoryId) el('category').value = x.categoryId;
    layout();
    if (quick) el('payee').focus();

    const fail = (m) => { const p = f.querySelector('#sferr'); p.textContent = m; p.hidden = false; };
    function save(again) {
      f.querySelector('#sferr').hidden = true;
      const t = curType();
      const amt = parseAmount(el('amount').value);
      if (amt == null || amt === 0) return fail('Bitte einen gültigen Betrag eingeben (z. B. 12.50).');
      const abs = Math.abs(amt);
      const data = {
        accountId: el('account').value, toAccountId: t === 'transfer' ? el('to').value : null, payee: t === 'transfer' ? '' : el('payee').value,
        categoryId: needsCategory() ? (el('category').value || null) : null, memo: el('memo').value,
        amount: t === 'out' ? -abs : abs, frequency: el('freq').value, nextDate: el('date').value
      };
      try { store.mutate((st) => { if (x) updateScheduled(st, x.id, data); else addScheduled(st, data); }); }
      catch (err) { return fail(err.message); }
      savedAny = true;
      if (!again) { toast(x ? 'Gespeichert.' : 'Geplante Buchung gespeichert.'); return close(true); }
      added.push(`${data.toAccountId ? 'Überweisung' : data.payee || '–'} · ${money(data.amount)}`);
      const box = f.querySelector('#added');
      if (box) { box.hidden = false; box.innerHTML = `<b>${added.length} erfasst:</b> ` + added.map(esc).join('; '); }
      el('amount').value = ''; el('payee').value = ''; el('memo').value = ''; el('category').value = ''; userPicked = false;
      if (curType() === 'in') fillCategories();
      toast('Gespeichert. Nächste Buchung …');
      (curType() === 'transfer' ? el('amount') : el('payee')).focus();
    }
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (quick && (el('amount').value.trim() || el('payee').value.trim())) return save(true);   // Enter = speichern + nächste
      if (quick) return close(savedAny);
      save(false);
    });
    const sn = d.querySelector('#save-new'); if (sn) sn.addEventListener('click', () => save(true));
    const del = d.querySelector('#sdel');
    if (del) del.addEventListener('click', async () => {
      if (!await confirmDialog('Diese geplante Buchung löschen? Bereits verbuchte Termine bleiben erhalten.', 'Löschen', { danger: true })) return;
      store.mutate((st) => deleteScheduled(st, x.id)); toast('Gelöscht.', '', { label: 'Rückgängig', fn: () => store.undo() }); close(true);
    });
  });
}

// ---------------------------------------------------------------- Fällige Termine prüfen
let dueOpen = false;
/** Fällige Buchungen zur Bestätigung vorschlagen: übernehmen, ändern, überspringen. Verpasste Termine kommen einer nach dem anderen. */
export async function openDueDialog() {
  if (dueOpen) return;
  dueOpen = true;
  try {
    await modal('Fällige Buchungen', '<div id="due"></div>', (d, close) => {
      const root = d.querySelector('#due');
      const draw = () => {
        const s = store.get();
        const due = dueScheduled(s, todayISO());
        if (!due.length) { root.innerHTML = '<div class="empty small"><p>Alles erledigt.</p></div><div class="actions"><span class="grow"></span><button class="btn primary" data-v="close">Schliessen</button></div>'; return; }
        const total = due.reduce((n, e) => n + e.count, 0);
        root.innerHTML = `<p class="muted">Diese Buchungen sind fällig. Prüfe sie und übernimm sie ins Konto. Verpasste Termine kommen einer nach dem anderen.</p>
          ${due.map((e) => { const x = s.scheduled.find((y) => y.id === e.id); const missing = !x.toAccountId && !x.categoryId && getAccount(s, x.accountId)?.onBudget;
            return `<div class="duerow"><div class="duehead"><span><b>${esc(title(s, x))}</b><small>${esc(sub(s, x))} · ${formatDate(e.date)}${e.count > 1 ? ` · ${e.count - 1} weitere verpasst` : ''}</small></span>
              <span class="a ${x.toAccountId ? 'zero' : moneyCls(x.amount)}">${money(x.amount)}</span></div>
              <div class="actions wrap"><button class="btn small primary" data-do="post" data-id="${x.id}">${missing ? 'Kategorie wählen' : 'Übernehmen'}</button><button class="btn small" data-do="edit" data-id="${x.id}">Ändern</button><button class="btn small" data-do="skip" data-id="${x.id}">Überspringen</button></div></div>`; }).join('')}
          <div class="actions"><button class="btn" data-v="close">Später</button><span class="grow"></span><button class="btn primary" data-do="all">Alle ${total} übernehmen</button></div>`;
      };
      d.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-do],[data-v]'); if (!b) return;
        if (b.dataset.v) return close(true);
        const id = b.dataset.id, act = b.dataset.do;
        try {
          if (act === 'post') {
            const x = getScheduled(store.get(), id);
            const missing = !x.toAccountId && !x.categoryId && getAccount(store.get(), x.accountId)?.onBudget;
            if (missing) await editOccurrence(id); else { store.mutate((st) => postScheduled(st, id)); toast('Gebucht.'); }
          } else if (act === 'edit') await editOccurrence(id);
          else if (act === 'skip') { store.mutate((st) => skipScheduled(st, id)); toast('Übersprungen.'); }
          else if (act === 'all') {
            let posted = 0, failed = 0;
            store.mutate((st) => {
              for (const e2 of dueScheduled(st, todayISO())) {
                for (let n = 0; n < 1000; n++) {
                  const y = getScheduled(st, e2.id);
                  if (!y || y.nextDate > todayISO()) break;
                  try { postScheduled(st, e2.id); posted++; } catch { failed++; break; }
                }
              }
            });
            toast(`${posted} Buchungen gebucht.${failed ? ' ' + failed + ' brauchen noch eine Kategorie (bitte einzeln prüfen).' : ''}`, failed ? 'err' : '');
          }
        } catch (err) { toast(err.message, 'err'); }
        draw();
      });
      draw();
    }, { wide: true });
  } finally { dueOpen = false; }
}

/** Einen fälligen Termin vor dem Verbuchen anpassen (Datum, Betrag, Empfänger, Kategorie). Die Vorlage bleibt unverändert. */
function editOccurrence(id) {
  const s = store.get();
  const x = getScheduled(s, id);
  const transfer = !!x.toAccountId;
  const html = `<form id="of" data-autosave novalidate>
    <p class="muted">${esc(title(s, x))} · ${esc(getAccount(s, x.accountId)?.name || '')}. Gilt nur für diese Buchung, die Vorlage bleibt wie sie ist.</p>
    <label class="f"><span>Datum</span><input type="date" name="date" value="${esc(x.nextDate)}"></label>
    ${transfer ? '' : `<label class="f"><span>Empfänger / Zahler</span><input name="payee" value="${esc(x.payee)}"></label>`}
    ${transfer && !(getAccount(s, x.accountId).onBudget !== getAccount(s, x.toAccountId).onBudget) ? '' : `<label class="f"><span>Kategorie</span><select name="category"><option value="">Bitte wählen …</option>${categoryOptions(s, x.categoryId || '', { income: true })}</select></label>`}
    <label class="f"><span>Betrag (CHF${transfer ? '' : ', Ausgabe mit Minus'})</span><input name="amount" inputmode="decimal" value="${esc(amountToInput(x.amount))}"></label>
    <label class="f"><span>Notiz</span><input name="memo" value="${esc(x.memo)}"></label>
    <p class="err" id="oerr" hidden></p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Buchen</button></div></form>`;
  return modal('Buchung anpassen', html, (d, close) => {
    const f = d.querySelector('#of');
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const amt = parseAmount(f.elements.amount.value);
      if (amt == null || amt === 0) { const p = d.querySelector('#oerr'); p.textContent = 'Bitte einen gültigen Betrag eingeben.'; p.hidden = false; return; }
      const o = { date: f.elements.date.value, amount: amt, memo: f.elements.memo.value };
      if (f.elements.payee) o.payee = f.elements.payee.value;
      if (f.elements.category) o.categoryId = f.elements.category.value || null;
      try { store.mutate((st) => postScheduled(st, id, o)); } catch (err) { const p = d.querySelector('#oerr'); p.textContent = err.message; p.hidden = false; return; }
      toast('Gebucht.'); close(true);
    });
  });
}

// ---------------------------------------------------------------- Import aus YNAB-JSON
async function importJson() {
  const f = await pickTextFile('.json,application/json'); if (!f) return;
  let r;
  try { r = parseYnabScheduled(f.text, store.get()); } catch (e) { return toast(e.message, 'err'); }
  if (!r.items.length) return toast(r.warnings[0] || 'Keine geplanten Buchungen gefunden.', 'err');
  const s = store.get();
  const list = r.items.slice(0, 12).map((it) => `${it.toAccountId ? 'Überweisung' : it.payee || '–'}  ${money(it.amount)}  (${FREQUENCIES[it.frequency].label}, ab ${formatDate(it.nextDate)})`).join('\n');
  const text = `${r.items.length} geplante Buchungen gefunden${r.items.length > 12 ? ' (die ersten 12):' : ':'}\n${list}${r.warnings.length ? '\n\nHinweise:\n' + r.warnings.slice(0, 8).join('\n') + (r.warnings.length > 8 ? '\n… ' + (r.warnings.length - 8) + ' weitere' : '') : ''}`;
  if (!await confirmDialog(text, `${r.items.length} übernehmen`, { title: 'Import geplanter Buchungen' })) return;
  store.mutate((st) => importScheduled(st, r.items));
  toast(`${r.items.length} geplante Buchungen übernommen.`);
}

// ---------------------------------------------------------------- Aktionen
actions['goto-scheduled'] = () => nav.go('#geplant');
actions['new-sched'] = () => openScheduledDialog();
actions['quick-sched'] = () => openScheduledDialog({ quick: true });
actions['edit-sched'] = (el) => openScheduledDialog({ id: el.dataset.id });
actions['open-due'] = () => openDueDialog().then(() => rerender.fn());
actions['import-sched-json'] = importJson;

/** Beim Start / Zurückkehren in die App: fällige Termine vorschlagen (höchstens alle 10 Minuten, nie über einem offenen Dialog). */
/** Fällige Vorlagen automatisch verbuchen (auch verpasste Termine, einer nach dem anderen). Gibt die Anzahl verbuchter Buchungen zurück. */
export function autoPostDue() {
  let posted = 0;
  const today = todayISO();
  for (let round = 0; round < 1000; round++) {
    const due = dueScheduled(store.get(), today).filter((d) => !failed.has(d.id));
    if (!due.length) break;
    for (const d of due) {
      try { store.mutate((st) => postScheduled(st, d.id)); posted++; }
      catch { failed.add(d.id); }          // z. B. Kategorie fehlt: bleibt für die manuelle Prüfung
    }
  }
  return posted;
}
const failed = new Set();
let lastPrompt = 0;
export function maybePromptDue() {
  if (document.querySelector('dialog[open]')) return;
  const n = autoPostDue();
  if (n) { toast(`${n} fällige Buchung${n === 1 ? '' : 'en'} automatisch verbucht.`); rerender.fn(); }
  if (Date.now() - lastPrompt < 600000) return;
  if (!dueScheduled(store.get(), todayISO()).length) return;
  lastPrompt = Date.now();
  openDueDialog().then(() => rerender.fn());
}
