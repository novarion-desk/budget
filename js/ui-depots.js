// Depots und Portfolios: Karte auf der Konten-Seite (mit Gesamtübersicht), Dialog zum Bearbeiten, Screenshot-Import mit KI.
import { esc, modal, toast, confirmDialog } from './dom.js';
import * as store from './store.js';
import { todayISO, parseAmount, amountToInput, formatDate } from './format.js';
import { actions, money, moneyCls, rerender, listRow, pageHead } from './ui-common.js';
import { addDepot, updateDepot, deleteDepot, setDepotValue, setDepotPositions, getDepot, overview, depotPrompt, DEPOT_SCHEMA, mapDepotResult } from './depots.js';
import * as ai from './ai.js';
import { imageToJpeg } from './ui-ai.js';

const OK = 'budget.ai.consent3';

/** Karte «Gesamtübersicht» + «Depots», für die Konten-Seite. */
export function depotsCardHtml(s) {
  const depots = (s.depots || []).filter((d) => !d.closed);
  const o = overview(s, todayISO());
  const rows = depots.map((d) => listRow({ icon: 'trend', tone: 'konten', title: esc(d.name), desc: esc(d.bank || '') + (d.positions.length ? (d.bank ? ' · ' : '') + d.positions.length + ' Positionen' : '') + (d.history.length ? ((d.bank || d.positions.length) ? ' · ' : '') + 'Stand ' + formatDate(d.history[d.history.length - 1].date) : ''), value: money(d.value), valueCls: moneyCls(d.value), act: 'open-depot', id: d.id })).join('');
  const over = depots.length ? `<h2 class="sec">Gesamtübersicht</h2><div class="card"><table class="tbl pm"><tbody>
      <tr><td>Konten</td><td class="num">${money(o.accountsTotal)}</td></tr>
      <tr><td>Depots</td><td class="num">${money(o.depotsTotal)}</td></tr>
      <tr><td><b>Gesamtvermögen</b></td><td class="num"><b class="${moneyCls(o.total)}">CHF ${money(o.total)}</b></td></tr></tbody></table>
      <p class="muted">Depots liegen ausserhalb des Budgets: Wertänderungen verändern «Zu verteilen» nicht. Der Verlauf steht unter Berichte.</p></div>` : '';
  return `${over}<h2 class="sec">Depots und Portfolios${depots.length ? ` <span>CHF ${money(o.depotsTotal)}</span>` : ''}</h2>
    ${depots.length ? `<div class="card list">${rows}</div>` : '<div class="card"><p class="muted">Aktien, Fonds oder Säule 3a bei einer Bank: Wert von Hand eintragen oder per Screenshot von der KI einlesen lassen. Die Werte fliessen in die Gesamtübersicht, nicht ins Budget.</p></div>'}
    <p><button class="btn" data-act="add-depot">+ Depot</button></p>`;
}

actions['add-depot'] = () => openDepotDialog();
actions['open-depot'] = (el) => openDepotDialog(el.dataset.id);

const posRow = (p = {}) => `<tr class="pos"><td><input name="pname" value="${esc(p.name || '')}" placeholder="z. B. Nestlé N"></td><td><input name="pqty" inputmode="decimal" value="${p.qty == null ? '' : esc(String(p.qty))}" placeholder="Anzahl"></td><td class="num"><input name="pval" inputmode="decimal" value="${p.value ? esc(amountToInput(p.value)) : ''}" placeholder="Wert"></td><td><button type="button" class="btn small" data-rm aria-label="Position entfernen">×</button></td></tr>`;

/** Depot anlegen oder bearbeiten. */
export function openDepotDialog(id) {
  const s = store.get();
  const d = id ? getDepot(s, id) : null;
  const hist = d ? d.history.slice(-8).reverse() : [];
  const html = `<form id="df" novalidate>
    <label class="f"><span>Name</span><input name="name" value="${esc(d ? d.name : '')}" placeholder="z. B. Depot Bank A" required></label>
    <label class="f"><span>Bank / Anbieter</span><input name="bank" value="${esc(d ? d.bank : '')}" placeholder="optional"></label>
    <div class="actions wrap"><button type="button" class="btn" id="d-shot">📷 Screenshot mit KI einlesen</button><button type="button" class="btn" id="d-add">+ Position</button></div>
    <input type="file" id="d-file" accept="image/*" hidden>
    <div class="aibar" id="d-bar" hidden role="status"><span></span><i></i></div>
    <p class="err" id="d-err" role="alert" hidden></p><p class="hint" id="d-warn" hidden></p>
    <div class="tblwrap"><table class="tbl pm aitbl"><thead><tr><th>Position</th><th>Anzahl</th><th class="num">Wert (CHF)</th><th></th></tr></thead><tbody id="d-pos">${d ? d.positions.map(posRow).join('') : ''}</tbody></table></div>
    <div class="row2"><label class="f"><span>Gesamtwert (CHF)</span><input name="value" inputmode="decimal" value="${d && d.value ? esc(amountToInput(d.value)) : ''}" placeholder="0.00"></label>
    <label class="f"><span>Stand per</span><input type="date" name="date" value="${todayISO()}"></label></div>
    <p class="muted" id="d-note">Mit Positionen ist der Gesamtwert ihre Summe, sonst trägst du ihn von Hand ein (z. B. einmal im Monat).</p>
    ${hist.length ? `<details><summary class="muted">Verlauf</summary><table class="tbl pm"><tbody>${hist.map((h) => `<tr><td>${esc(formatDate(h.date))}</td><td class="num">${money(h.value)}</td></tr>`).join('')}</tbody></table></details>` : ''}
    <p class="err" id="derr" hidden></p>
    <div class="actions">${d ? '<button type="button" class="btn danger" id="d-del">Löschen</button>' : ''}<span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  return modal(d ? 'Depot bearbeiten' : 'Depot hinzufügen', html, (dlg, close) => {
    const f = dlg.querySelector('#df'), tb = dlg.querySelector('#d-pos'), valIn = f.elements.value;
    const err = (t) => { const p = dlg.querySelector('#derr'); p.textContent = t; p.hidden = false; };
    const readPos = () => [...tb.querySelectorAll('tr.pos')].map((tr) => {
      const q = tr.querySelector('[name=pqty]').value.trim().replace(/['’\s]/g, '').replace(',', '.');
      const v = parseAmount(tr.querySelector('[name=pval]').value);
      return { name: tr.querySelector('[name=pname]').value.trim(), qty: q === '' || isNaN(+q) ? null : +q, value: v == null ? 0 : Math.abs(v) };
    });
    const sync = () => {
      const has = tb.querySelector('tr.pos');
      valIn.readOnly = !!has;
      if (has) valIn.value = amountToInput(readPos().reduce((n, p) => n + p.value, 0));
    };
    sync();
    tb.addEventListener('input', sync);
    tb.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { e.target.closest('tr').remove(); sync(); } });
    dlg.querySelector('#d-add').addEventListener('click', () => { tb.insertAdjacentHTML('beforeend', posRow()); sync(); tb.lastElementChild.querySelector('input').focus(); });

    const shot = dlg.querySelector('#d-shot'), file = dlg.querySelector('#d-file'), bar = dlg.querySelector('#d-bar'), warn = dlg.querySelector('#d-warn');
    shot.addEventListener('click', async () => {
      if (!ai.hasKey()) { toast('Zuerst unter Mehr → Einstellungen den KI-Schlüssel eingeben.', 'err'); return; }
      if (!localStorage.getItem(OK)) {
        if (!await confirmDialog('Dein Screenshot wird an Google (Gemini) gesendet, nur jetzt, wenn du ein Bild wählst. Er wird nicht gespeichert. Die gelesenen Werte siehst du zuerst als Liste und kannst sie ändern, bevor du speicherst. Tipp: Namen und Kontonummern vorher abdecken.', 'Verstanden', { title: 'Was an Google geht' })) return;
        localStorage.setItem(OK, '1');
      }
      file.click();
    });
    file.addEventListener('change', async () => {
      const fl = file.files && file.files[0]; file.value = '';
      if (!fl) return;
      dlg.querySelector('#d-err').hidden = true; warn.hidden = true;
      shot.disabled = true; bar.hidden = false; const t0 = Date.now();
      try {
        const img = await imageToJpeg(fl, 1800, 0.85);
        const r = await ai.generate([{ text: 'Siehe Bild.' }, { inline_data: { mime_type: img.mime, data: img.data } }], { schema: DEPOT_SCHEMA, system: depotPrompt(), fast: true, maxTokens: 4000 });
        const m = mapDepotResult(r);
        if (m.positions.length) {
          tb.innerHTML = m.positions.map(posRow).join('');
          if (m.name && !f.elements.name.value.trim()) f.elements.name.value = m.name;
          sync();
        }
        const w = [...m.warnings, `${m.positions.length} Positionen gelesen in ${((Date.now() - t0) / 1000).toFixed(1)} s. Bitte prüfen, gespeichert wird erst mit «Speichern».`];
        warn.textContent = w.join(' '); warn.hidden = false;
      } catch (ex) { const p = dlg.querySelector('#d-err'); p.textContent = ex.message; p.hidden = false; }
      shot.disabled = false; bar.hidden = true;
    });

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const pos = readPos().filter((p) => p.name || p.value);
      let total = 0;
      if (!pos.length) { const v = valIn.value.trim() ? parseAmount(valIn.value) : 0; if (v == null || v < 0) return err('Ungültiger Gesamtwert.'); total = v; }
      const date = f.elements.date.value || todayISO();
      try {
        store.mutate((st) => {
          const dep = d ? updateDepot(st, d.id, { name: f.elements.name.value, bank: f.elements.bank.value }) : addDepot(st, { name: f.elements.name.value, bank: f.elements.bank.value });
          const changed = pos.length ? true : total !== dep.value || !dep.history.length;
          if (pos.length) setDepotPositions(st, dep.id, pos, date);
          else { if (dep.positions.length) dep.positions = []; if (changed) setDepotValue(st, dep.id, total, date); }
        });
      } catch (x) { return err(x.message); }
      toast('Gespeichert.'); close(true); rerender.fn();
    });
    const del = dlg.querySelector('#d-del');
    if (del) del.addEventListener('click', async () => {
      if (!await confirmDialog('Das Depot «' + d.name + '» mit allen Werten löschen? Das lässt sich mit «Rückgängig» zurücknehmen.', 'Löschen', { danger: true })) return;
      store.mutate((st) => deleteDepot(st, d.id)); toast('Depot gelöscht.', '', { label: 'Rückgängig', fn: () => store.undo() }); close(true); rerender.fn();
    });
  });
}

/** Eigene Seite «Depots» (Gesamtübersicht, Liste, + Depot). */
export function renderDepots(root) {
  const s = store.get();
  root.innerHTML = `<div class="page">${pageHead({ title: 'Depots', desc: 'Aktien, Fonds und Portfolios', back: 'goto-accounts' })}${depotsCardHtml(s)}</div>`;
}
