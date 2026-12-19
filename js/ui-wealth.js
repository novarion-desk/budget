// Seite «Vermögen»: Nettovermögen, Aufteilung, Verlauf; Posten anlegen und bearbeiten (Haus, PK, 3. Säule, Hypothek, Schulden).
import { esc, modal, toast, confirmDialog } from './dom.js';
import * as store from './store.js';
import { todayISO, currentMonth, addMonths, parseAmount, amountToInput, formatDate, formatMonth } from './format.js';
import { accountBalance } from './model.js';
import { actions, money, moneyCls, rerender, listRow, pageHead } from './ui-common.js';
import { capitalTaxRate, KINDS, isDebt, getItem, addItem, updateItem, deleteItem, setItemValue, wealthOverview, wealthSeries, houseCalc, ITEM_SCHEMA, itemPrompt, mapItemResult, targetGap, requiredOwn, priceFromOwn } from './wealth.js';
import { lineChart, donut, barsH } from './charts.js';
import { composition, depotMix, hasHistory } from './wealthmix.js';
import * as ai from './ai.js';
import { imageToJpeg } from './ui-ai.js';

const OK = 'budget.ai.consent5';
const SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
let series = [];
const view = { scope: localStorage.getItem('budget.wealth.scope') || 'all', by: localStorage.getItem('budget.wealth.by') || 'class', shape: localStorage.getItem('budget.wealth.shape') || 'pie', sel: -1 };
const keep = () => { localStorage.setItem('budget.wealth.scope', view.scope); localStorage.setItem('budget.wealth.by', view.by); localStorage.setItem('budget.wealth.shape', view.shape); };
const BY = [['class', 'Anlageklasse'], ['currency', 'Währung'], ['depot', 'Depot'], ['group', 'Gruppe']];
const SHAPES = [['pie', 'Kreis'], ['bars', 'Balken'], ['list', 'Liste']];
const seg = (list, cur, act, key) => `<div class="mixbar seg" role="group">${list.map(([k, l]) => `<button type="button" class="segb${cur === k ? ' on' : ''}" data-act="${act}" data-${key}="${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;

/** Abschnitt «Zusammensetzung»: Kreis, Balken oder Liste; Antippen zeigt die Posten dahinter. */
function mixHtml(s) {
  const c = composition(s, todayISO());
  if (!c.slices.length) return '';
  const dm = depotMix(s, view.by), isDep = view.scope === 'depots' && dm.slices.length;
  const sl = isDep ? dm.slices : c.slices, total = isDep ? dm.total : c.total;
  const scope = [['all', 'Gesamtvermögen'], ['depots', 'Depots']];
  return `<section class="card chartcard" id="mix"><h2>Zusammensetzung</h2>
    ${seg(scope, view.scope, 'mix-scope', 'v')}${isDep ? seg(BY, view.by, 'mix-by', 'v') : ''}${seg(SHAPES, view.shape, 'mix-shape', 'v')}
    <div class="chartbox" id="mixchart" data-total="${total}"></div>
    ${view.shape === 'bars' ? '' : `<ul class="mixleg" id="mixleg">${sl.map((x, i) => `<li data-i="${i}" tabindex="0" role="button"><span class="sw" style="background:var(--p${i % 8 + 1})"></span><span class="nm">${esc(x.label)}</span><span class="vl">CHF ${money(x.value)}<small>${Math.round(x.share * 100)} %</small></span></li>`).join('')}</ul>`}
    <div class="mixdetail" id="mixdetail" aria-live="polite"><p class="muted">Tippe auf ein Stück oder eine Zeile für die Posten dahinter.</p></div>
    ${!isDep && c.debtTotal ? `<p class="mixnote muted">Ohne Abzug von ${c.debts.map((d) => esc(d.label)).join(', ')} (CHF ${money(c.debtTotal)}). Nettovermögen: CHF ${money(c.net)}.</p>` : ''}
    ${isDep && view.by === 'class' ? '<p class="mixnote muted">Die Anlageklasse schlägt die App aus dem Namen vor. Ändern kannst du sie bei jeder Position im Depot.</p>' : ''}</section>`;
}
function mixMount(root, s) {
  const box = root.querySelector('#mixchart'); if (!box) return;
  const c = composition(s, todayISO());
  const dm = depotMix(s, view.by), isDep = view.scope === 'depots' && dm.slices.length;
  const sl = isDep ? dm.slices : c.slices;
  if (view.sel >= sl.length) view.sel = -1;
  const w = Math.floor(box.clientWidth) || 320;
  const draw = () => { box.innerHTML = view.shape === 'bars' ? barsH(sl.map((x) => ({ label: x.label + ' · ' + Math.round(x.share * 100) + ' %', value: x.value })), { width: w }) : view.shape === 'pie' ? donut(sl.map((x, i) => ({ label: x.label, value: x.value, c: i + 1 })), { width: w }) : ''; };
  const show = (i) => {
    view.sel = i;
    box.querySelectorAll('.mark.sel').forEach((x) => x.classList.remove('sel'));
    root.querySelectorAll('#mixleg li.sel').forEach((x) => x.classList.remove('sel'));
    const svgEl = box.querySelector('svg'), m = box.querySelector(`.mark[data-i="${i}"]`);
    if (svgEl) svgEl.classList.toggle('has-sel', !!m);
    if (m) m.classList.add('sel');
    const li = root.querySelector(`#mixleg li[data-i="${i}"]`); if (li) li.classList.add('sel');
    const x = sl[i], d = root.querySelector('#mixdetail');
    d.innerHTML = `<h3 class="sec">${esc(x.label)} <span>CHF ${money(x.value)} · ${Math.round(x.share * 100)} %</span></h3><table class="tbl pm"><tbody>${x.items.map((it) => `<tr><td>${esc(it.name)}${it.note ? `<br><small class="muted">${esc(it.note)}</small>` : ''}</td><td class="num">${money(it.value)}</td></tr>`).join('')}</tbody></table>`;
  };
  draw();
  box.addEventListener('click', (e) => { const m = e.target.closest('.mark'); if (m) show(+m.dataset.i); });
  box.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.mark')) { e.preventDefault(); show(+e.target.closest('.mark').dataset.i); } });
  const leg = root.querySelector('#mixleg');
  if (leg) { leg.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) show(+li.dataset.i); }); leg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const li = e.target.closest('li'); if (li) { e.preventDefault(); show(+li.dataset.i); } } }); }
  if (view.sel >= 0) show(view.sel);
}
actions['mix-scope'] = (el) => { view.scope = el.dataset.v; view.sel = -1; keep(); rerender.fn(); };
actions['mix-by'] = (el) => { view.by = el.dataset.v; view.sel = -1; keep(); rerender.fn(); };
actions['mix-shape'] = (el) => { view.shape = el.dataset.v; keep(); rerender.fn(); };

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
    ${has ? mixHtml(s) : ''}
    <p><button class="btn primary" data-act="add-item">+ Posten</button> <button class="btn" data-act="goto-house">Was kann ich mir leisten?</button></p>
    <h2 class="sec">Aktiven <span>CHF ${money(o.assets)}</span></h2>
    <div class="card list">${listRow({ icon: 'konten', tone: 'konten', title: 'Konten', desc: 'Girokonten, Sparen, Bargeld', value: money(o.accounts), act: 'goto-accounts' })}${listRow({ icon: 'trend', tone: 'konten', title: 'Depots', desc: 'Aktien und Fonds', value: money(o.depots), act: 'goto-depots' })}</div>
    ${o.assetGroups.map(group).join('') || '<p class="muted">Noch kein Haus, keine PK und keine 3. Säule erfasst. Mit «+ Posten» legst du sie an, den Wert trägst du von Hand ein (mit «Stand per»).</p>'}
    <h2 class="sec">Passiven <span>CHF ${money(o.debts)}</span></h2>
    ${o.debtGroups.map(group).join('') || '<p class="muted">Keine Hypothek oder Schulden erfasst. Mehrere Hypothek-Tranchen legst du als einzelne Posten an.</p>'}
    ${has && hasHistory(series) ? `<section class="card chartcard"><h2>Verlauf Nettovermögen</h2><p class="pdesc">Stand am Monatsende, letzte 12 Monate. Posten ohne Verlauf zählen erst ab ihrem ersten «Stand per».</p><div class="chartbox" id="wchart"></div><p class="chart-detail" id="wdetail" aria-live="polite">Tippe auf einen Wert für den genauen Betrag.</p>
      <details class="tview"><summary>Als Tabelle anzeigen</summary><table class="chk-table"><thead><tr><th>Monatsende</th><th class="num">Aktiven</th><th class="num">Passiven</th><th class="num">Netto</th></tr></thead><tbody>${series.map((p) => `<tr><td>${esc(formatMonth(p.month))}</td><td class="num">${money(p.assets)}</td><td class="num">${money(p.debts)}</td><td class="num">${money(p.net)}</td></tr>`).join('')}</tbody></table></details></section>` : ''}
    <p class="hint">Haus, PK, 3. Säule und Hypotheken trägst du von Hand ein, zum Beispiel einmal im Quartal. Sie verändern «Zu verteilen» im Budget nicht.</p></div>`;
  mixMount(root, s);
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

// ---------------------------------------------------------------- Rechner «Was kann ich mir leisten?»
const K_HOUSE = 'budget.house.calc';
const loadCalc = () => { try { return JSON.parse(localStorage.getItem(K_HOUSE) || '{}') || {}; } catch { return {}; } };
actions['goto-house'] = () => { location.hash = '#haus'; };

export function renderHouse(root) {
  const s = store.get(), today = todayISO(), saved = loadCalc(), sv = saved.src || {};
  const rows = [];
  for (const a of s.accounts.filter((x) => !x.closed)) { const v = accountBalance(s, a.id, today); if (v > 0) rows.push({ key: 'acc:' + a.id, label: a.name, sub: 'Konto', value: v, pension: false, use: true }); }
  for (const d of (s.depots || []).filter((x) => !x.closed)) if (d.value > 0) rows.push({ key: 'dep:' + d.id, label: d.name, sub: 'Depot', value: d.value, pension: false, use: true });
  for (const a of (s.assets || []).filter((x) => !x.closed && !isDebt(x.kind))) rows.push({ key: 'ast:' + a.id, label: a.name, sub: KINDS[a.kind].label, value: a.value, pension: a.kind === 'pension' || a.kind === 'pillar3a', use: a.kind === 'other', house: a.kind === 'house', deduct: false });
  rows.push({ key: 'free', label: 'Eigener Betrag (frei)', sub: 'Leeres Feld: trage selbst ein, was du zusätzlich einsetzen kannst', value: 0, pension: false, use: true, free: true, amount: 0 });
  const oldMort = (s.assets || []).filter((x) => !x.closed && x.kind === 'mortgage').reduce((n, x) => n + x.value, 0);
  for (const r of rows) { const x = sv[r.key]; if (x) { r.use = !!x.use; r.amount = x.amount; r.deduct = !!x.deduct; r.debt = x.debt; r.taxPct = x.taxPct; } if (r.amount == null) r.amount = r.value; if (r.debt == null) r.debt = oldMort; }
  const html = `<div class="page">${pageHead({ title: 'Was kann ich mir leisten?', desc: 'Reine Rechnung, ändert nichts im Budget', back: 'goto-wealth' })}
    <p class="muted">Hake an, welches Vermögen du fürs Haus einsetzt. Den Betrag kannst du ändern, zum Beispiel «von der PK nehme ich 100'000». Dazu die Hypothek: Eigenmittel plus Hypothek ergibt den möglichen Kaufpreis.</p>
    ${true ? `<h2 class="sec">Eigenmittel</h2><div class="card list" id="hc-rows">${rows.map((r) => `<div class="avr" data-key="${esc(r.key)}" data-pension="${r.pension ? 1 : 0}" data-house="${r.house ? 1 : 0}"><label class="avn"><input type="checkbox" class="pick"${r.use ? ' checked' : ''} aria-label="Einsetzen"> <b>${esc(r.label)}</b><small class="muted">${esc(r.sub)}${r.free ? '' : ' · vorhanden CHF ' + money(r.value)}${r.pension ? ' · Vorsorgegeld' : ''}</small></label><input name="v" inputmode="decimal" aria-label="${r.house ? 'Hauswert' : 'Betrag'} in CHF" value="${esc(amountToInput(r.amount))}">${r.house ? `<label class="avn hcd"><input type="checkbox" class="ded"${r.deduct ? ' checked' : ''}> Hypothek abziehen<small class="muted">Beim Verkauf wird zuerst die bestehende Hypothek zurückbezahlt. Hauswert und Hypothek kannst du ändern, z. B. erwarteter Verkaufspreis.</small></label><input name="d" inputmode="decimal" aria-label="Bestehende Hypothek in CHF" value="${esc(amountToInput(r.debt))}"><small class="muted hcn"></small>` : ''}${r.pension ? `<label class="avn hcd"><span>Kapitalsteuer (%)</span><input name="t" inputmode="decimal" class="hct" placeholder="auto" aria-label="Kapitalsteuer in Prozent, leer für automatisch" value="${r.taxPct != null && r.taxPct !== '' ? esc(String(r.taxPct)) : ''}"></label><small class="muted hcx"></small>` : ''}</div>`).join('')}</div>` : '<p class="muted">Noch kein Vermögen erfasst. Konten, Depots, PK und 3. Säule findest du auf der Vermögensseite.</p>'}
    <h2 class="sec">Vorsorgegelder: Kapitalsteuer</h2>
    <div class="card"><label class="f"><span>Zivilstand</span><select id="hc-civil"><option value="single"${saved.civil === 'married' ? '' : ' selected'}>Alleinstehend</option><option value="married"${saved.civil === 'married' ? ' selected' : ''}>Verheiratet</option></select></label>
      <p class="muted">Bei PK und 3. Säule wird automatisch eine Kapitalsteuer abgezogen (Näherung für Mettmenstetten ZH, beide Bezüge im selben Jahr zusammengerechnet). Du kannst den Satz bei der Zeile überschreiben. Faustregel, keine Steuerberechnung.</p></div>
    <h2 class="sec">Verkauf Haus und weitere Ausgaben</h2>
    <div class="card"><label class="f"><span>Verkaufskosten (% vom Hauswert, Makler)</span><input id="hc-sc" inputmode="decimal" value="${esc(String(saved.saleCostPct == null ? 2 : saved.saleCostPct))}"></label><small class="muted" id="hc-scv"></small>
      <label class="f"><span>Notar beim Verkauf (CHF)</span><input id="hc-no" inputmode="decimal" value="${esc(amountToInput(saved.notary == null ? 500000 : saved.notary))}"></label>
      <label class="f"><span>Umzugskosten (CHF)</span><input id="hc-mv" inputmode="decimal" value="${esc(amountToInput(saved.move == null ? 1000000 : saved.move))}"></label>
      <label class="f"><span>Übergangsfinanzierung (CHF)</span><input id="hc-br" inputmode="decimal" value="${esc(amountToInput(saved.bridge || 0))}"></label>
      <label class="f"><span>Renovation / Umbau (CHF)</span><input id="hc-rn" inputmode="decimal" value="${esc(amountToInput(saved.renovation || 0))}"></label>
      <label class="f"><span>Handänderungssteuer (% vom Kaufpreis)</span><input id="hc-ht" inputmode="decimal" value="${esc(String(saved.transferPct || 0))}"></label>
      <p class="muted">Verkaufskosten und Notar zählen nur, wenn das Haus oben angehakt ist. Keine Grundstückgewinnsteuer, weil der Erlös gleich ins neue Haus geht. Alle Beträge werden von den Eigenmitteln abgezogen.</p></div>
    <h2 class="sec">Hauspreis</h2>
    <div class="card"><div class="row2"><label class="f"><span>Hauspreis (CHF)</span><input id="hc-t" inputmode="decimal" placeholder="optional" value="${saved.target ? esc(amountToInput(saved.target)) : ''}"></label>
      <label class="f"><span>Eigenmittel-Anteil (%)</span><input id="hc-s" inputmode="decimal" value="${esc(String(saved.ownPct == null ? 20 : saved.ownPct))}"></label></div><div id="hc-gap" aria-live="polite"></div></div>
    <h2 class="sec">Hypothek</h2>
    <div class="card"><label class="f"><span>Hypothek (CHF)</span><input id="hc-m" inputmode="decimal" placeholder="0.00" value="${saved.mortgage ? esc(amountToInput(saved.mortgage)) : ''}"></label>
      <small class="muted" id="hc-ms"></small>
      <div class="actions wrap"><button type="button" class="btn" id="hc-auto">Aus Jahreslohn berechnen</button><button type="button" class="btn" id="hc-max">Maximal (80 % Belehnung)</button></div></div>
    <h2 class="sec">Nebenkosten und Tragbarkeit</h2>
    <div class="card"><div class="row2"><label class="f"><span>Kaufnebenkosten (%)</span><input id="hc-c" inputmode="decimal" value="${esc(String(saved.costPct == null ? 4 : saved.costPct))}"></label>
      <label class="f"><span>Jahreslohn brutto (CHF)</span><input id="hc-i" inputmode="decimal" placeholder="z. B. 270'000" value="${saved.income ? esc(amountToInput(saved.income)) : ''}"></label></div>
      <details><summary class="muted">Annahmen der Tragbarkeit</summary><div class="row2"><label class="f"><span>Kalkulatorischer Zins (%)</span><input id="hc-r" inputmode="decimal" value="${esc(String(saved.rate == null ? 5 : saved.rate))}"></label>
      <label class="f"><span>Tragbarkeit höchstens (%)</span><input id="hc-g" inputmode="decimal" value="${esc(String(saved.maxRatio == null ? 33 : saved.maxRatio))}"></label>
      <label class="f"><span>Unterhalt / Nebenkosten (% vom Preis)</span><input id="hc-u" inputmode="decimal" value="${esc(String(saved.upkeepPct == null ? 1 : saved.upkeepPct))}"></label></div>
      <label class="f"><span>Amortisation auf 2/3 in (Jahren)</span><input id="hc-y" inputmode="decimal" value="${esc(String(saved.amortYears == null ? 15 : saved.amortYears))}"></label></details>
      <p class="muted">Kaufnebenkosten (Notar, Grundbuch, Handänderungssteuer) sind je nach Kanton verschieden, oft 2 bis 5 %. Du zahlst sie aus Eigenmitteln.</p></div>
    <div class="card hcres" id="hc-res" aria-live="polite"></div>
    <div id="hc-warn"></div>
    <p class="hint">Faustregeln, keine Beratung: Banken verlangen meist mindestens 20 % Eigenmittel, davon mindestens 10 % nicht aus PK oder 3. Säule. Die Tragbarkeit rechnet mit einem kalkulatorischen Zins (meist 5 %), Unterhalt und Amortisation auf zwei Drittel des Preises, höchstens ein Drittel des Bruttoeinkommens. Das sind Faustregeln, keine Zusage: Bitte mit deiner Bank klären.</p></div>`;
  root.innerHTML = html;
  let manual = !!saved.manual && !!saved.mortgage;
  const read = () => {
    const src = {}, list = [];
    for (const row of root.querySelectorAll('#hc-rows .avr')) {
      const use = row.querySelector('input.pick').checked, v = parseAmount(row.querySelector('[name=v]').value), amount = v == null || v < 0 ? 0 : v;
      const ded = row.querySelector('.ded'), dv = row.querySelector('[name=d]');
      const debt = dv ? Math.max(0, parseAmount(dv.value) || 0) : 0, deduct = !!(ded && ded.checked);
      const tv = row.querySelector('[name=t]'), tt = tv && tv.value.trim() !== '' ? Number(tv.value.replace(',', '.')) : null, taxPct = tt != null && isFinite(tt) && tt >= 0 ? tt : null;
      src[row.dataset.key] = { use, amount, deduct, debt, taxPct }; list.push({ use, amount, pension: row.dataset.pension === '1', house: row.dataset.house === '1', deduct, debt, taxPct, el: row });
      const hn = row.querySelector('.hcn'); if (hn) hn.textContent = deduct ? 'Netto fürs Haus: CHF ' + money(Math.max(0, amount - debt)) + (debt > amount ? ' (Hypothek höher als der Wert)' : '') : '';
    }
    const mv = root.querySelector('#hc-m').value.trim() ? parseAmount(root.querySelector('#hc-m').value) : 0;
    const num = (id, d) => { const v = Number(String(root.querySelector(id).value).replace(',', '.')); return isFinite(v) && v >= 0 && root.querySelector(id).value.trim() !== '' ? v : d; };
    const iv = root.querySelector('#hc-i').value.trim() ? parseAmount(root.querySelector('#hc-i').value) : 0;
    const money0 = (id, d) => { const e = root.querySelector(id), v = e.value.trim() ? parseAmount(e.value) : d; return v == null || v < 0 ? 0 : v; };
    return { civil: root.querySelector('#hc-civil').value, saleCostPct: num('#hc-sc', 0), notary: money0('#hc-no', 0), move: money0('#hc-mv', 0), bridge: money0('#hc-br', 0), renovation: money0('#hc-rn', 0), transferPct: num('#hc-ht', 0), src, list, mortgage: mv == null || mv < 0 ? 0 : mv, costPct: num('#hc-c', 0), income: iv == null || iv < 0 ? 0 : iv, rate: num('#hc-r', 5), maxRatio: num('#hc-g', 33), manual: manual, upkeepPct: num('#hc-u', 1), amortYears: num('#hc-y', 15), ownPct: num('#hc-s', 20), target: (() => { const t = root.querySelector('#hc-t').value.trim() ? parseAmount(root.querySelector('#hc-t').value) : 0; return t == null || t < 0 ? 0 : t; })() };
  };
  const upd = () => {
    const st = read(), { src, list, mortgage } = st;
    const auto = !manual && st.income > 0;
    const r = houseCalc({ sources: list, mortgage, autoMortgage: auto, maxRatio: st.maxRatio, costPct: st.costPct, income: st.income, maxRatio: st.maxRatio, manual, rate: st.rate, upkeepPct: st.upkeepPct, amortYears: st.amortYears, civil: st.civil, saleCostPct: st.saleCostPct, notary: st.notary, move: st.move, bridge: st.bridge, renovation: st.renovation, transferPct: st.transferPct });
    { const used = list.filter((x) => x.use && x.pension && x.amount > 0); for (const x of list) { const e = x.el.querySelector('.hcx'); if (!e) continue; const d = x.use ? r.taxes_by[used.indexOf(x)] : null; e.textContent = d ? 'Steuer ' + (d.rate) + ' % = CHF ' + money(d.tax) + (x.taxPct == null ? ' (automatisch)' : '') + ' · netto CHF ' + money(d.amount - d.tax) : ''; } }
    { const mi = root.querySelector('#hc-m'); if (auto && document.activeElement !== mi) mi.value = amountToInput(r.mortgage);
      root.querySelector('#hc-ms').textContent = st.income > 0 ? (auto ? 'Automatisch aus dem Jahreslohn (Tragbarkeit höchstens ' + st.maxRatio + ' %). Zum Ändern einfach überschreiben.' : 'Von Hand eingetragen. Aus dem Lohn wären es CHF ' + money(r.maxByIncome) + '.') : 'Trage den Jahreslohn ein, dann berechnet die App die mögliche Hypothek.'; }
    root.querySelector('#hc-scv').textContent = r.saleCosts ? 'Verkaufskosten CHF ' + money(r.saleCosts) : 'Haus nicht angehakt: keine Verkaufskosten';
    root.querySelector('#hc-res').innerHTML = `<div class="stats" style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s3)"><div class="stat"><small>Eigenmittel (nach Abzügen)</small><b>CHF ${money(r.own)}</b></div><div class="stat"><small>Hypothek</small><b>CHF ${money(r.mortgage)}</b></div></div>
      <p class="hcp">Möglicher Kaufpreis<b class="${r.price ? 'pos' : 'zero'}">CHF ${money(r.price)}</b></p><small class="muted">Belehnung ${r.price ? r.ltv.toFixed(1) : '0'} % · Eigenmittel ${r.price ? (r.own / r.price * 100).toFixed(1) : '0'} % vom Preis${r.costs ? ' · Nebenkosten CHF ' + money(r.costs) + ' (aus Eigenmitteln)' : ''}</small>
      ${r.taxes || r.extra ? `<small class="muted">Vor Abzügen CHF ${money(r.grossOwn)}${r.taxes ? ' · Kapitalsteuer − CHF ' + money(r.taxes) : ''}${r.saleCosts ? ' · Verkaufskosten − CHF ' + money(r.saleCosts) : ''}${r.notary ? ' · Notar − CHF ' + money(r.notary) : ''}${st.move ? ' · Umzug − CHF ' + money(st.move) : ''}${st.bridge ? ' · Übergang − CHF ' + money(st.bridge) : ''}${st.renovation ? ' · Renovation − CHF ' + money(st.renovation) : ''}</small>` : ''}
      ${r.afford ? `<div class="hcp"><span>Tragbarkeit (Faustregel)</span><b class="${r.afford.ok ? 'pos' : 'neg'}">${r.afford.ratio.toFixed(1)} % vom Einkommen</b><small class="muted">Jährlich CHF ${money(r.afford.yearly)} (monatlich CHF ${money(r.afford.monthly)}): Zins ${money(r.afford.interest)}, Unterhalt ${money(r.afford.upkeep)}, Amortisation ${money(r.afford.amort)}. Ziel höchstens 33 %. Dafür braucht es ein Einkommen von ca. CHF ${money(r.afford.neededIncome)}.</small></div>` : '<small class="muted">Mit Bruttoeinkommen siehst du die Tragbarkeit.</small>'}`;
    const need = requiredOwn(st.target, st.ownPct), gp = targetGap(r.own, need), maxPrice = priceFromOwn(r.own, st.ownPct);
    const head = gp.state === 'none' ? '<small class="muted">Trage einen Hauspreis ein, dann siehst du, wie viele Eigenmittel nötig sind und was noch fehlt.</small>'
      : gp.state === 'short' ? `<p class="hcp">Noch nötig<b class="neg">CHF ${money(gp.missing)}</b></p><small class="muted">Nötig bei ${st.ownPct} % von CHF ${money(st.target)}: CHF ${money(need)}. Vorhanden CHF ${money(r.own)}.</small>`
      : `<p class="hcp">${gp.state === 'reached' ? 'Genau erreicht' : 'Schon darüber'}<b class="pos">${gp.over ? '+ CHF ' + money(gp.over) : 'CHF 0.00'}</b></p><small class="muted">Nötig bei ${st.ownPct} % von CHF ${money(st.target)}: CHF ${money(need)}. Vorhanden CHF ${money(r.own)}.</small>`;
    root.querySelector('#hc-gap').innerHTML = head + (maxPrice ? `<p class="hcp">Möglicher Hauspreis aus den Eigenmitteln<b class="pos">CHF ${money(maxPrice)}</b></p><small class="muted">Eigenmittel CHF ${money(r.own)} bei ${st.ownPct} % Anteil.</small>` : '');
    root.querySelector('#hc-warn').innerHTML = r.warnings.map((w) => `<div class="card fc bad"><p>${esc(w)}</p></div>`).join('');
    try { localStorage.setItem(K_HOUSE, JSON.stringify({ src, mortgage: r.mortgage, civil: st.civil, saleCostPct: st.saleCostPct, notary: st.notary, move: st.move, bridge: st.bridge, renovation: st.renovation, transferPct: st.transferPct, costPct: st.costPct, income: st.income, rate: st.rate, upkeepPct: st.upkeepPct, amortYears: st.amortYears, target: st.target, ownPct: st.ownPct })); } catch {}
    return r;
  };
  upd();
  root.querySelector('#hc-m').addEventListener('input', () => { manual = true; });
  root.querySelector('#hc-auto').addEventListener('click', () => { manual = false; upd(); });
  root.addEventListener('input', upd); root.addEventListener('change', upd);
  const max = root.querySelector('#hc-max');
  if (max) max.addEventListener('click', () => { const st = read(), r = houseCalc({ sources: st.list, mortgage: 0, costPct: st.costPct }); root.querySelector('#hc-m').value = amountToInput(r.maxMortgage80); manual = true; upd(); });
}
