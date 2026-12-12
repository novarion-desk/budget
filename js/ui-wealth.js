// Seite «Vermögen»: Nettovermögen, Aufteilung, Verlauf; Posten anlegen und bearbeiten (Haus, PK, 3. Säule, Hypothek, Schulden).
import { esc, modal, toast, confirmDialog } from './dom.js';
import * as store from './store.js';
import { todayISO, currentMonth, addMonths, parseAmount, amountToInput, formatDate, formatMonth } from './format.js';
import { actions, money, moneyCls, rerender, listRow, pageHead } from './ui-common.js';
import { KINDS, isDebt, getItem, addItem, updateItem, deleteItem, setItemValue, wealthOverview, wealthSeries, ITEM_SCHEMA, itemPrompt, mapItemResult } from './wealth.js';
import { lineChart } from './charts.js';
import * as ai from './ai.js';
import { imageToJpeg } from './ui-ai.js';

const OK = 'budget.ai.consent5';
const SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
let series = [];

const itemRow = (a) => listRow({ icon: isDebt(a.kind) ? 'down' : 'trend', tone: isDebt(a.kind) ? 'buchungen' : 'konten', title: esc(a.name), desc: [esc(a.institution || ''), a.rate != null ? a.rate + ' %' : '', a.dueDate ? 'fällig ' + esc(formatDate(a.dueDate)) : '', a.history.length ? 'Stand ' + esc(formatDate(a.history[a.history.length - 1].date)) : '', a.note ? esc(a.note) : ''].filter(Boolean).join(' · '), value: (isDebt(a.kind) ? '−' : '') + money(a.value), valueCls: isDebt(a.kind) ? 'neg' : '', act: 'open-item', id: a.id });

export function renderWealth(root) {
  const s = store.get(), o = wealthOverview(s, todayISO());
  const has = (s.assets || []).length || (s.depots || []).length || s.accounts.length;
  const months = []; for (let i = 11; i >= 0; i--) months.push(addMonths(currentMonth(), -i));
  series = wealthSeries(s, months);
  const aTotal = Math.max(o.assets, 1);
  const bar = o.assets > 0 ? `<div class="wbar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(o.debts / aTotal * 100))}%"></i></div><small class="muted">Schulden entsprechen ${Math.round(o.debts / aTotal * 100)} % der Aktiven.</small>` : '';
  const group = (g) => `<h3 class="sec">${esc(g.label)} <span>CHF ${money(g.value)}</span></h3><div class="card list">${g.items.map(itemRow).join('')}</div>`;
  root.innerHTML = `<div class="page">${pageHead({ title: 'Vermögen', desc: 'Alles zusammen, auch ausserhalb des Budgets', back: 'goto-accounts' })}
    ${has ? `<div class="card bal"><span>Nettovermögen</span><b class="${moneyCls(o.net)}">CHF ${money(o.net)}</b></div>
    <div class="stats" style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s3)"><div class="stat"><small>Aktiven</small><b>${money(o.assets)}</b></div><div class="stat"><small>Passiven</small><b class="${o.debts ? 'neg' : ''}">${o.debts ? '−' : ''}${money(o.debts)}</b></div></div>${bar}` : ''}
    <p><button class="btn primary" data-act="add-item">+ Posten</button></p>
    <h2 class="sec">Aktiven <span>CHF ${money(o.assets)}</span></h2>
    <div class="card list">${listRow({ icon: 'konten', tone: 'konten', title: 'Konten', desc: 'Girokonten, Sparen, Bargeld', value: money(o.accounts), act: 'goto-accounts' })}${listRow({ icon: 'trend', tone: 'konten', title: 'Depots', desc: 'Aktien und Fonds', value: money(o.depots), act: 'goto-depots' })}</div>
    ${o.assetGroups.map(group).join('') || '<p class="muted">Noch kein Haus, keine PK und keine 3. Säule erfasst. Mit «+ Posten» legst du sie an, den Wert trägst du von Hand ein (mit «Stand per»).</p>'}
    <h2 class="sec">Passiven <span>CHF ${money(o.debts)}</span></h2>
    ${o.debtGroups.map(group).join('') || '<p class="muted">Keine Hypothek oder Schulden erfasst. Mehrere Hypothek-Tranchen legst du als einzelne Posten an.</p>'}
    ${has ? `<section class="card chartcard"><h2>Verlauf Nettovermögen</h2><p class="pdesc">Stand am Monatsende, letzte 12 Monate. Posten ohne Verlauf zählen erst ab ihrem ersten «Stand per».</p><div class="chartbox" id="wchart"></div><p class="chart-detail" id="wdetail" aria-live="polite">Tippe auf einen Wert für den genauen Betrag.</p>
      <details class="tview"><summary>Als Tabelle anzeigen</summary><table class="chk-table"><thead><tr><th>Monatsende</th><th class="num">Aktiven</th><th class="num">Passiven</th><th class="num">Netto</th></tr></thead><tbody>${series.map((p) => `<tr><td>${esc(formatMonth(p.month))}</td><td class="num">${money(p.assets)}</td><td class="num">${money(p.debts)}</td><td class="num">${money(p.net)}</td></tr>`).join('')}</tbody></table></details></section>` : ''}
    <p class="hint">Haus, PK, 3. Säule und Hypotheken trägst du von Hand ein, zum Beispiel einmal im Quartal. Sie verändern «Zu verteilen» im Budget nicht.</p></div>`;
  const box = root.querySelector('#wchart');
  if (box) {
    const draw = () => { box.innerHTML = lineChart(series.map((p) => ({ label: SHORT[+p.month.slice(5, 7) - 1], value: p.net })), { width: Math.floor(box.clientWidth) || 320 }); };
    draw();
    box.addEventListener('click', (e) => {
      const m = e.target.closest('.mark'); if (!m) return;
      box.querySelectorAll('.mark.sel').forEach((x) => x.classList.remove('sel')); box.querySelector('svg').classList.add('has-sel'); m.classList.add('sel');
      const p = series[+m.dataset.i]; root.querySelector('#wdetail').innerHTML = `<b>Ende ${esc(formatMonth(p.month))}</b>&nbsp;· Aktiven CHF ${money(p.assets)} · Passiven CHF ${money(p.debts)} · Netto <span class="${moneyCls(p.net)}">CHF ${money(p.net)}</span>`;
    });
  }
}

actions['add-item'] = () => openItemDialog();
actions['open-item'] = (el) => openItemDialog(el.dataset.id);

/** Posten anlegen oder bearbeiten. */
export function openItemDialog(id) {
  const s = store.get(), a = id ? getItem(s, id) : null;
  const hist = a ? a.history.slice(-8).reverse() : [];
  const kind = a ? a.kind : 'house';
  const html = `<form id="wf" novalidate>
    <label class="f"><span>Art</span><select name="kind" ${a ? 'disabled' : ''}>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label class="f"><span>Name</span><input name="name" value="${esc(a ? a.name : '')}" placeholder="z. B. Einfamilienhaus, PK Muster AG, Tranche 1" required></label>
    <label class="f"><span>Bank / Pensionskasse</span><input name="institution" value="${esc(a && a.institution || '')}" placeholder="optional"></label>
    <div class="actions wrap"><button type="button" class="btn" id="w-shot">📷 Ausweis oder Vertrag mit KI einlesen</button></div>
    <input type="file" id="w-file" accept="image/*" hidden>
    <div class="aibar" id="w-bar" hidden role="status"><span></span><i></i></div>
    <p class="err" id="w-err" role="alert" hidden></p><p class="hint" id="w-warn" hidden></p>
    <div class="row2"><label class="f"><span id="w-vl">Wert (CHF)</span><input name="value" inputmode="decimal" value="${a && a.value ? esc(amountToInput(a.value)) : ''}" placeholder="0.00"></label>
    <label class="f"><span>Stand per</span><input type="date" name="date" value="${todayISO()}"></label></div>
    <div class="row2" id="w-debt" hidden><label class="f"><span>Zinssatz (%)</span><input name="rate" inputmode="decimal" value="${a && a.rate != null ? esc(String(a.rate)) : ''}" placeholder="z. B. 1.85"></label>
    <label class="f"><span>Fällig am</span><input type="date" name="dueDate" value="${esc(a && a.dueDate || '')}"></label></div>
    <label class="f"><span>Notiz</span><input name="note" value="${esc(a && a.note || '')}" placeholder="optional"></label>
    ${hist.length ? `<details><summary class="muted">Verlauf</summary><table class="tbl pm"><tbody>${hist.map((h) => `<tr><td>${esc(formatDate(h.date))}</td><td class="num">${money(h.value)}</td></tr>`).join('')}</tbody></table></details>` : ''}
    <p class="err" id="werr" hidden></p>
    <div class="actions">${a ? '<button type="button" class="btn danger" id="w-del">Löschen</button>' : ''}<span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  return modal(a ? 'Posten bearbeiten' : 'Posten hinzufügen', html, (dlg, close) => {
    const f = dlg.querySelector('#wf');
    const err = (t) => { const p = dlg.querySelector('#werr'); p.textContent = t; p.hidden = false; };
    const kindNow = () => (a ? a.kind : f.elements.kind.value);
    const sync = () => { dlg.querySelector('#w-debt').hidden = kindNow() !== 'mortgage'; dlg.querySelector('#w-vl').textContent = isDebt(kindNow()) ? 'Restschuld (CHF)' : 'Wert (CHF)'; };
    sync(); f.elements.kind.addEventListener('change', sync);
    const shot = dlg.querySelector('#w-shot'), file = dlg.querySelector('#w-file'), bar = dlg.querySelector('#w-bar'), warn = dlg.querySelector('#w-warn');
    shot.addEventListener('click', async () => {
      if (!ai.hasKey()) { toast('Zuerst unter Mehr → Einstellungen den KI-Schlüssel eingeben.', 'err'); return; }
      if (!localStorage.getItem(OK)) {
        if (!await confirmDialog('Dein Bild wird an Google (Gemini) gesendet, nur jetzt, wenn du eines wählst. Es wird nicht gespeichert. Die gelesenen Werte siehst du im Formular und bestätigst sie selbst. Tipp: Namen, AHV-Nummer und Kontonummern vorher abdecken.', 'Verstanden', { title: 'Was an Google geht' })) return;
        localStorage.setItem(OK, '1');
      }
      file.click();
    });
    file.addEventListener('change', async () => {
      const fl = file.files && file.files[0]; file.value = '';
      if (!fl) return;
      dlg.querySelector('#w-err').hidden = true; warn.hidden = true; shot.disabled = true; bar.hidden = false;
      try {
        const img = await imageToJpeg(fl, 1800, 0.85);
        const r = await ai.generate([{ text: 'Siehe Bild.' }, { inline_data: { mime_type: img.mime, data: img.data } }], { schema: ITEM_SCHEMA, system: itemPrompt(), fast: true, maxTokens: 800 });
        const m = mapItemResult(r);
        if (!a && m.kind) f.elements.kind.value = m.kind;
        if (m.name && !f.elements.name.value.trim()) f.elements.name.value = m.name;
        if (m.institution && !f.elements.institution.value.trim()) f.elements.institution.value = m.institution;
        if (m.value) f.elements.value.value = amountToInput(m.value);
        if (m.date) f.elements.date.value = m.date;
        if (m.rate !== '') f.elements.rate.value = String(m.rate);
        if (m.dueDate) f.elements.dueDate.value = m.dueDate;
        sync();
        warn.textContent = 'Gelesen' + (m.value ? ': CHF ' + money(m.value) : '') + (m.date ? ' per ' + formatDate(m.date) : '') + '. Bitte prüfen, gespeichert wird erst mit «Speichern».'; warn.hidden = false;
      } catch (ex) { const p = dlg.querySelector('#w-err'); p.textContent = ex.message; p.hidden = false; }
      shot.disabled = false; bar.hidden = true;
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = f.elements.value.value.trim() ? parseAmount(f.elements.value.value) : 0;
      if (v == null || v < 0) return err('Ungültiger Wert.');
      const date = f.elements.date.value || todayISO();
      const extra = { institution: f.elements.institution.value, note: f.elements.note.value };
      if (kindNow() === 'mortgage') { extra.rate = f.elements.rate.value.trim().replace(',', '.'); extra.dueDate = f.elements.dueDate.value; }
      try {
        store.mutate((st) => {
          if (a) { updateItem(st, a.id, { name: f.elements.name.value, ...extra }); if (v !== getItem(st, a.id).value || !getItem(st, a.id).history.some((h) => h.date === date)) setItemValue(st, a.id, v, date); }
          else addItem(st, { kind: f.elements.kind.value, name: f.elements.name.value, value: v, date, ...extra });
        });
      } catch (x) { return err(x.message); }
      toast('Gespeichert.'); close(true); rerender.fn();
    });
    const del = dlg.querySelector('#w-del');
    if (del) del.addEventListener('click', async () => {
      if (!await confirmDialog('«' + a.name + '» mit allen Werten löschen? Das lässt sich mit «Rückgängig» zurücknehmen.', 'Löschen', { danger: true })) return;
      store.mutate((st) => deleteItem(st, a.id)); toast('Gelöscht.', '', { label: 'Rückgängig', fn: () => store.undo() }); close(true); rerender.fn();
    });
  }, { wide: true });
}
