// Depots und Portfolios: Karte auf der Konten-Seite, Seite «Depots» mit Umschalter, Dialog zum Bearbeiten,
// Screenshot-Import und «Kurse aktualisieren» (KI mit Websuche, immer erst Vorschlag, nie automatisch gespeichert).
import { esc, modal, toast, confirmDialog } from './dom.js';
import * as store from './store.js';
import { todayISO, parseAmount, amountToInput, formatDate } from './format.js';
import { actions, money, moneyCls, rerender, listRow, pageHead } from './ui-common.js';
import { addDepot, updateDepot, deleteDepot, setDepotValue, setDepotPositions, applyPrices, getDepot, overview, depotPrompt, depotTextPrompt, DEPOT_SCHEMA, mapDepotResult, parseTable, groupPositions, NO_GROUP, pricePrompt, mapPrices, validIsin, repairPositionIds, dupPositionIds, CLASSES, classOf, posValue } from './depots.js';
import { extractJson } from './aiimport.js';
import { fetchFx } from './fx.js';
import { uid } from './model.js';
import * as ai from './ai.js';
import * as eod from './eodhd.js';
import { imageToJpeg } from './ui-ai.js';

const OK = 'budget.ai.consent3', OK_PRICE = 'budget.ai.consent4', OK_TEXT = 'budget.ai.consent5';
const ov = { by: 'depot', only: '' };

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
actions['dep-by'] = (el) => { ov.by = el.dataset.by; rerender.fn(); };
actions['dep-only'] = (el) => { ov.only = el.dataset.g === 'none' ? NO_GROUP : el.dataset.g === 'all' ? '' : el.dataset.g; rerender.fn(); };
actions['dep-prices-all'] = () => {
  if (dupPositionIds(store.get())) store.mutate((st) => repairPositionIds(st));   // zwei Positionen mit derselben ID bekommen verschiedene IDs
  const s = store.get();
  const pos = [];
  for (const d of (s.depots || []).filter((x) => !x.closed)) for (const p of d.positions) pos.push({ ...p, depotId: d.id, depotName: d.name });
  openPriceReview(pos, (updates) => {
    const by = new Map();
    for (const u of updates) { const p = pos.find((x) => x.id === u.posId); if (p) (by.get(p.depotId) || by.set(p.depotId, []).get(p.depotId)).push(u); }
    let n = 0;
    store.mutate((st) => { for (const [id, list] of by) n += applyPrices(st, id, list, todayISO()); });
    toast(n + ' Kurse übernommen.', '', { label: 'Rückgängig', fn: () => store.undo() }); rerender.fn();
  });
};

/** Eigene Seite «Depots»: Umschalter nach Depot / Gruppe / Währung, Ein-Klick-Filter auf eine Gruppe. */
export function renderDepots(root) {
  const s = store.get();
  const g = groupPositions(s, ov.by, ov.only);
  if (ov.only && ov.only !== NO_GROUP && !groupPositions(s, 'depot').allGroups.includes(ov.only)) ov.only = '';
  const chips = (all) => `<div class="chips"><button class="chip${!ov.only ? ' on' : ''}" data-act="dep-only" data-g="all">Alle</button>${all.map((x) => `<button class="chip${ov.only === x ? ' on' : ''}" data-act="dep-only" data-g="${esc(x)}">${esc(x)}</button>`).join('')}<button class="chip${ov.only === NO_GROUP ? ' on' : ''}" data-act="dep-only" data-g="none">Ohne Gruppe</button></div>`;
  const blocks = g.groups.map((x) => `<details class="card dgrp"><summary><span class="dgl">${esc(x.label)}</span><span class="dgv">CHF ${money(x.value)} <small class="muted">${Math.round(x.share * 100)} %</small></span></summary>
      <div class="dbar"><i style="width:${Math.max(2, Math.round(x.share * 100))}%"></i></div>
      <table class="tbl pm"><tbody>${x.items.map((p) => `<tr><td>${esc(p.name)}${p.isin ? ` <small class="muted">${esc(p.isin)}</small>` : ''}<br><small class="muted">${[ov.by !== 'depot' ? esc(p.depotName) : '', ov.by !== 'group' && p.group ? esc(p.group) : '', p.qty != null ? p.qty + ' Stk.' : '', p.price ? 'Kurs ' + money(p.price) + (p.priceDate ? ' (' + esc(formatDate(p.priceDate)) + ')' : '') : '', p.note ? esc(p.note) : ''].filter(Boolean).join(' · ')}</small></td><td class="num">${money(p.value)}</td></tr>`).join('')}</tbody></table></details>`).join('');
  root.innerHTML = `<div class="page">${pageHead({ title: 'Depots', desc: 'Aktien, Fonds und Portfolios', back: 'goto-accounts' })}
    ${g.total || g.groups.length ? `<div class="seg" role="radiogroup" aria-label="Darstellung">${[['depot', 'Nach Depot'], ['group', 'Nach Gruppe']].map(([k, l]) => `<button type="button" class="segb${ov.by === k ? ' on' : ''}" data-act="dep-by" data-by="${k}">${l}</button>`).join('')}</div>
    ${g.allGroups.length ? chips(g.allGroups) : '<p class="muted">Tipp: Gib Positionen eine Gruppe (z. B. «Kinder»), dann siehst du sie mit einem Klick einzeln.</p>'}
    <div class="card bal"><span>${ov.only ? (ov.only === NO_GROUP ? 'Ohne Gruppe' : esc(ov.only)) : 'Alle Positionen'}</span><b>CHF ${money(g.total)}</b></div>
    ${blocks || '<p class="muted">Keine Positionen in dieser Auswahl.</p>'}
    <p><button class="btn" data-act="dep-prices-all">🔄 Kurse aktualisieren (${eod.hasKey() ? 'EODHD' : 'KI'})</button></p>` : ''}
    ${depotsCardHtml(s)}</div>`;
}

const posRow = (p = {}) => `<div class="posrow" data-id="${esc(p.id || uid())}" data-price="${p.price || ''}" data-pdate="${esc(p.priceDate || '')}" data-psrc="${esc(p.priceSource || '')}" data-pnat="${p.priceNative || ''}" data-pcurx="${esc(p.priceCur || '')}" data-etk0="${esc(p.eodTicker || '')}">
  <div class="prow"><label class="pf grow2"><small>Name</small><input name="pname" value="${esc(p.name || '')}" placeholder="z. B. Nestlé N" aria-label="Name"></label><button type="button" class="btn small" data-rm aria-label="Position entfernen">×</button></div>
  <div class="prow"><label class="pf qty"><small>Anzahl</small><input name="pqty" inputmode="decimal" value="${p.qty == null ? '' : esc(String(p.qty))}" placeholder="0" aria-label="Anzahl"></label><label class="pf val"><small>Kurs CHF / Stk.</small><input name="ppr" inputmode="decimal" value="${p.price ? esc(amountToInput(p.price)) : ''}" placeholder="0.00" aria-label="Kurs pro Stück in CHF"></label><label class="pf val"><small>Wert CHF (gesamt)</small><input name="pval" inputmode="decimal" value="${p.value ? esc(amountToInput(p.value)) : ''}" placeholder="0.00" aria-label="Wert in CHF"></label><label class="pf tiny"><small>Whg.</small><input name="pcur" value="${esc(p.currency || '')}" placeholder="CHF" aria-label="Währung"></label></div>
  <div class="prow"><label class="pf"><small>ISIN</small><input name="pisin" value="${esc(p.isin || '')}" placeholder="CH0038863350" aria-label="ISIN" autocapitalize="characters" spellcheck="false"></label><label class="pf"><small>Börsen-Symbol</small><input name="petk" value="${esc(p.eodTicker || '')}" placeholder="NESN.SW" aria-label="Börsen-Symbol" autocapitalize="characters" spellcheck="false"></label></div>
  <div class="prow"><label class="pf"><small>Anlageklasse</small><select name="pcls" aria-label="Anlageklasse"><option value="">Automatisch: ${esc(CLASSES[classOf(p)])}</option>${Object.entries(CLASSES).map(([k, v]) => `<option value="${k}"${p.assetClass === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
  <div class="prow"><label class="pf"><small>Gruppe</small><input name="pgroup" value="${esc(p.group || '')}" list="dgroups" placeholder="z. B. Kinder" aria-label="Gruppe"></label><label class="pf"><small>Notiz</small><input name="pnote" value="${esc(p.note || '')}" placeholder="optional" aria-label="Notiz"></label></div>${p.price ? `<small class="muted pinfo">Kurs ${p.priceNative ? esc(p.priceCur) + ' ' + p.priceNative.toFixed(2) + ' = CHF ' : 'CHF '}${money(p.price)}${p.priceDate ? ' vom ' + esc(formatDate(p.priceDate)) : ''}${p.priceSource ? ' · ' + esc(p.priceSource) : ''} (KI, ungeprüft)</small>` : ''}</div>`;

/** Kurse per KI mit Websuche holen und als Vorschlag zeigen. onApply(updates) bekommt nur die abgehakten. */
export async function openPriceReview(positions, onApply) {
  const list = positions.filter((p) => p.name && p.qty > 0);
  if (!list.length) { toast('Es braucht Positionen mit Name und Anzahl.', 'err'); return; }
  if (eod.hasKey()) return openEodReview(list, onApply);
  if (!ai.hasKey()) { toast('Zuerst unter Mehr → Einstellungen den KI-Schlüssel (oder den EODHD-Schlüssel) eingeben.', 'err'); return; }
  if (!localStorage.getItem(OK_PRICE)) {
    if (!await confirmDialog('Name, ISIN und Währung deiner Positionen gehen an Google (Gemini), und die KI sucht damit im Web nach Kursen. Anzahl und Werte gehen nicht mit. Für die Umrechnung in CHF holt die App EZB-Wechselkurse bei frankfurter.dev (nur Währungscodes). Du bekommst nur einen Vorschlag und bestätigst selbst. Die Kurse sind eine KI-Schätzung, keine amtlichen Kurse.', 'Verstanden', { title: 'Was an Google geht' })) return;
    localStorage.setItem(OK_PRICE, '1');
  }
  const html = `<div id="pr-wait"><p>Die KI sucht die Kurse (kann bis zu einer Minute dauern) …</p><div class="aibar" role="status"><span></span><i></i></div></div><div id="pr-res" hidden></div>`;
  return modal('Kurse aktualisieren', html, async (d, close) => {
    const wait = d.querySelector('#pr-wait'), res = d.querySelector('#pr-res');
    let r, knowledge = false, searchErr = '';
    try {
      r = await ai.generate([{ text: pricePrompt(list, todayISO(), 'search') }], { tools: [{ google_search: {} }], withMeta: true, maxTokens: 4000 });
    } catch (ex) {
      if (!ex.modelFail) { wait.innerHTML = `<p class="err">${esc(ex.message)}</p><p class="muted">Du kannst die Werte auch von Hand oder per Screenshot eintragen.</p>`; return; }
      searchErr = ex.message; knowledge = true;
      wait.querySelector('p').textContent = 'Websuche geht nicht, die KI versucht es aus ihrem Wissen …';
      try { r = await ai.generate([{ text: pricePrompt(list, todayISO(), 'knowledge') }], { withMeta: true, maxTokens: 4000 }); }
      catch (ex2) { wait.innerHTML = `<p class="err">${esc(ex2.message)}</p><p class="muted">Mit Websuche: ${esc(searchErr)}</p><p class="muted">Das ist eine Begrenzung bei Google für deinen Schlüssel (Gratis-Kontingent), nicht ein Fehler der App. Du kannst die Werte von Hand oder per Screenshot eintragen.</p>`; return; }
    }
    let json; try { json = extractJson(r.text); } catch { json = null; }
    let fx = {}, fxDate = '';
    try { const need = ((json && json.kurse) || []).map((k) => String(k.waehrung || '').toUpperCase().replace('GBX', 'GBP')).filter(Boolean); const f = await fetchFx(need); fx = f.rates; fxDate = f.date; } catch (exf) { searchErr += (searchErr ? ' ' : '') + exf.message; }
    const ups = mapPrices(json, list, fx);
    wait.hidden = true; res.hidden = false;
    const sure = ups.filter((u) => !u.none).length;
    res.innerHTML = `<div class="card fc bad"><b>${knowledge ? 'Aus dem Wissen der KI, evtl. veraltet' : 'KI-Schätzung aus der Websuche'}</b><p class="muted">${knowledge ? 'Die Websuche war nicht verfügbar (' + esc(searchErr) + '). Die Kurse stammen aus dem Trainingswissen der KI und können Monate alt sein. ' : ''}Keine amtlichen Kurse, Börse, Währung und Datum können abweichen. Fremdwährungen werden mit dem aktuellen EZB-Kurs${fxDate ? ' vom ' + esc(formatDate(fxDate)) : ''} in CHF umgerechnet. Bitte mit deiner Bank vergleichen. Gespeichert wird erst mit «Übernehmen».</p></div>
      <p class="muted">${sure} von ${ups.length} Kursen gefunden.</p>
      <div class="avl">${ups.map((u) => { const p = list.find((x) => x.id === u.posId); return `<div class="avr" data-id="${esc(u.posId)}"><label class="avn"><input type="checkbox" class="pick" ${u.none || !u.sure || knowledge ? '' : 'checked'} ${u.none ? 'disabled' : ''} aria-label="Übernehmen"> <b>${esc(p.name)}</b><small class="muted">${esc(p.isin || '')}${p.depotName ? ' · ' + esc(p.depotName) : ''}</small>${u.none ? `<small class="bad">${esc(u.warning)}</small>` : `<small class="muted">Kurs CHF ${money(u.price)}${u.date ? ' · ' + esc(formatDate(u.date)) : ' · Datum unbekannt'}${u.source ? ' · ' + esc(u.source) : ''}<br>bisher ${money(p.value)}</small>${u.sure ? '' : '<small class="bad">unsicher, bitte prüfen</small>'}${u.warning ? `<small class="muted">${esc(u.warning)}</small>` : ''}`}</label>${u.none ? '' : `<input name="v" inputmode="decimal" aria-label="Neuer Wert" value="${esc(amountToInput(u.value))}">`}</div>`; }).join('')}</div>
      ${r.sources && r.sources.length ? `<details><summary class="muted">Quellen der Suche (${r.sources.length})</summary><ul class="warnl">${r.sources.slice(0, 12).map((x) => `<li>${esc(x.title || x.uri)}</li>`).join('')}</ul></details>` : ''}
      <p class="err" id="pr-err" hidden></p><div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="pr-go">Übernehmen</button></div>`;
    res.querySelector('#pr-go').addEventListener('click', () => {
      const out = [];
      for (const row of res.querySelectorAll('.avr')) {
        if (!row.querySelector('input.pick')?.checked) continue;
        const u = ups.find((x) => x.posId === row.dataset.id), v = parseAmount(row.querySelector('[name=v]').value);
        if (v == null || v < 0) { const e = res.querySelector('#pr-err'); e.textContent = 'Ungültiger Wert bei einer Position.'; e.hidden = false; return; }
        out.push({ posId: u.posId, price: u.price, value: v, date: u.date, source: (knowledge ? 'KI-Wissen' : u.source), native: u.native, cur: u.cur, ticker: u.ticker });
      }
      if (!out.length) { toast('Nichts gewählt.', 'err'); return; }
      close(true); onApply(out);
    });
  }, { wide: true });
}

const OK_EOD = 'budget.eodhd.consent1';
/** Kurse über EODHD (ISIN oder per Namenssuche bestätigter Ticker → Kurs), die ältesten zuerst, so viele wie das Tageslimit erlaubt. Immer erst Vorschlag. */
async function openEodReview(list, onApply) {
  if (!localStorage.getItem(OK_EOD)) {
    if (!await confirmDialog('Die ISIN deiner Positionen und dein EODHD-Schlüssel gehen an eodhd.com, um Kurse zu holen. Anzahl und Werte gehen nicht mit. Für die Umrechnung in CHF holt die App EZB-Wechselkurse bei frankfurter.dev (nur Währungscodes). Du bekommst nur einen Vorschlag und bestätigst selbst. Weiter?', 'Weiter')) return;
    localStorage.setItem(OK_EOD, '1');
  }
  const html = `<div id="pr-wait"><p>EODHD wird abgefragt …</p><div class="aibar" role="status"><span></span><i></i></div></div><div id="pr-res" hidden></div>`;
  return modal('Kurse aktualisieren (EODHD)', html, async (d, close) => {
    const wait = d.querySelector('#pr-wait'), res = d.querySelector('#pr-res');
    const fail = (m) => { wait.innerHTML = `<p class="err">${esc(m)}</p><p class="muted">Du kannst die Werte auch von Hand eintragen, oder den EODHD-Schlüssel unter Einstellungen entfernen, dann nutzt die App wieder die KI-Suche.</p>`; };
    let u; try { u = await eod.usage(); } catch (ex) { fail(ex.message); return; }
    if (u.remaining < 1) { fail(`Das Tageslimit ist aufgebraucht (${u.used} von ${u.limit}). Morgen geht es weiter.`); return; }
    // Positionen ohne ISIN: zuerst über den Namen suchen und den Treffer bestätigen lassen (erst dann wird gesucht und gespeichert)
    let searchCalls = 0;
    const unm = list.filter((p) => !p.isin && !p.eodTicker);
    if (unm.length) {
      const found = [];
      let stop = '';
      for (const p of unm) {
        if (searchCalls >= u.remaining - 1) { stop = 'Tageslimit'; break; }
        wait.querySelector('p').textContent = `Suche nach Namen … ${found.length + 1} von ${unm.length}`;
        searchCalls++;
        try { found.push({ p, ...(await eod.searchByName(p.name, p.currency)) }); }
        catch (ex) { if (ex.notFound) found.push({ p, hits: [], sure: false }); else if (ex.limit) { stop = ex.message; break; } else { fail(ex.message); return; } }
      }
      const label = (h) => `${h.ticker} · ${h.name}${h.cur ? ' · ' + h.cur : ''}`, full = (h) => `${h.name} · Börse ${h.exchange}${h.cur ? ' · ' + h.cur : ''}${h.type ? ' · ' + h.type : ''}${h.isin ? ' · ' + h.isin : ''}`;
      wait.hidden = true; res.hidden = false;
      res.innerHTML = `<div class="card fc"><b>${unm.length} Positionen ohne ISIN</b><p class="muted">Die App hat über den Namen gesucht (SIX bevorzugt). Wähle pro Position den passenden Treffer, oder lass ihn weg und trage die ISIN selbst ein. Erst nach «Weiter» werden Kurse geholt und Symbol/ISIN bei «Übernehmen» an der Position gespeichert. ${searchCalls} Abrufe benutzt.${stop ? ' Gestoppt: ' + esc(stop) + '.' : ''}</p></div>
        <div class="avl">${found.map((f, i) => `<div class="avr" data-i="${i}"><label class="avn"><input type="checkbox" class="pick" ${f.sure && f.hits.length ? 'checked' : ''} ${f.hits.length ? '' : 'disabled'} aria-label="Zuordnen"> <b>${esc(f.p.name)}</b><small class="muted">${esc(f.p.depotName || '')}${f.p.currency ? ' · ' + esc(f.p.currency) : ''}${f.hits.length ? (f.sure ? '' : ' · unsicher, bitte prüfen') : ' · kein Treffer, ISIN von Hand eintragen'}</small></label>${f.hits.length ? `<select name="h" aria-label="Treffer">${f.hits.map((h, k) => `<option value="${k}">${esc(label(h))}</option>`).join('')}</select><small class="muted hitinfo">${esc(full(f.hits[0]))}</small>` : ''}</div>`).join('')}</div>
        ${unm.length > found.length ? `<p class="muted">${unm.length - found.length} Positionen kommen beim nächsten Mal dran (Tageslimit).</p>` : ''}
        <div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="mt-go">Weiter mit Kursen</button></div>`;
      res.addEventListener('change', (e) => { if (e.target.name !== 'h') return; const row = e.target.closest('.avr'), h = found[+row.dataset.i].hits[+e.target.value], info = row.querySelector('.hitinfo'); if (info && h) info.textContent = full(h); });
      await new Promise((resolve) => res.querySelector('#mt-go').addEventListener('click', () => {
        for (const row of res.querySelectorAll('.avr')) {
          if (!row.querySelector('input.pick')?.checked) continue;
          const f = found[+row.dataset.i], h = f.hits[+row.querySelector('[name=h]').value];
          if (h) { f.p.eodTicker = h.ticker; f.p.matchCur = h.cur; f.p.matchIsin = validIsin(h.isin) ? h.isin : ''; }
        }
        res.hidden = true; wait.hidden = false; wait.querySelector('p').textContent = 'Kurse werden geholt …'; resolve();
      }));
    }
    const maxCalls = Math.min(300, u.remaining - searchCalls);
    if (maxCalls < 1) { fail('Das Tageslimit ist aufgebraucht. Morgen geht es weiter.'); return; }
    let r;
    try { r = await eod.fetchPrices(list, { maxCalls, today: todayISO() }); } catch (ex) { fail(ex.message); return; }
    let fx = {}, fxErr = '';
    try { const need = r.json.kurse.map((k) => String(k.waehrung || '').toUpperCase().replace('GBX', 'GBP')).filter(Boolean); fx = (await fetchFx(need)).rates; } catch (exf) { fxErr = exf.message; }
    const ups = mapPrices(r.json, list.filter((p) => r.json.kurse.some((k) => k.id === p.id)), fx);
    wait.hidden = true; res.hidden = false;
    const name = (id) => (list.find((x) => x.id === id) || {}).name || '';
    const left = r.skipped.length, noIsin = r.noIsin.length;
    res.innerHTML = `<div class="card fc"><b>Kurse von EODHD</b><p class="muted">Letzter Schlusskurs, nicht immer von heute. ${r.calls + searchCalls} Abrufe benutzt, heute noch ${Math.max(0, u.remaining - r.calls - searchCalls)} übrig.${fxErr ? ' ' + esc(fxErr) : ''}</p></div>
      <div class="avl">${ups.map((x) => { const p = list.find((q) => q.id === x.posId); return `<div class="avr" data-id="${esc(x.posId)}"><label class="avn"><input type="checkbox" class="pick" ${x.none || !x.sure ? '' : 'checked'} ${x.none ? 'disabled' : ''} aria-label="Übernehmen"> <b>${esc(p.name)}</b><small class="muted"> ${esc(x.source)}${x.date ? ' · ' + esc(formatDate(x.date)) : ''}</small></label>${x.none ? '' : `<input name="v" inputmode="decimal" value="${esc(amountToInput(x.value))}" aria-label="Neuer Wert">`}<small class="${x.warning ? 'err' : 'muted'}">${esc(x.warning || '')}</small></div>`; }).join('') || '<p class="muted">Nichts gefunden.</p>'}</div>
      ${Object.keys(r.notes).length ? `<ul class="warnl">${Object.entries(r.notes).map(([id, t]) => `<li>${esc(name(id))}: ${esc(t)}</li>`).join('')}</ul>` : ''}
      ${left ? `<p class="muted">${left} Positionen sind heute nicht mehr dran${r.stopped ? ' (' + esc(r.stopped) + ')' : ' (Tageslimit)'}. Morgen nochmals «Kurse aktualisieren», dann kommen die ältesten zuerst.</p>` : ''}
      ${noIsin ? `<p class="muted">${noIsin} Positionen ohne ISIN oder Treffer wurden übersprungen. Trage die ISIN ein, dann klappt es.</p>` : ''}
      <p class="err" id="pr-err" hidden></p><div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="pr-go">Übernehmen</button></div>`;
    res.querySelector('#pr-go').addEventListener('click', () => {
      const out = [];
      for (const row of res.querySelectorAll('.avr')) {
        if (!row.querySelector('input.pick')?.checked) continue;
        const x = ups.find((y) => y.posId === row.dataset.id), v = parseAmount(row.querySelector('[name=v]').value);
        if (v == null || v < 0) { const e = res.querySelector('#pr-err'); e.textContent = 'Ungültiger Wert bei einer Position.'; e.hidden = false; return; }
        out.push({ posId: x.posId, price: x.price, value: v, date: x.date, source: x.source, native: x.native, cur: x.cur, ticker: x.ticker, isin: x.isin });
      }
      // Ticker auch bei nicht übernommenen merken wäre Datenänderung ohne Bestätigung: nur bei Übernahme.
      if (!out.length) { toast('Nichts gewählt.', 'err'); return; }
      close(true); onApply(out);
    });
  }, { wide: true });
}

/** Rohantwort (Format der KI-Antwort) lesen: Kurse holen, in CHF umrechnen, Vorschlagsliste zeigen. onApply(positions, name). */
async function reviewImport(raw, how, onApply) {
  const cur = [...new Set(((raw && raw.positionen) || []).map((p) => String(p.waehrung || raw.waehrung || '').toUpperCase().replace('GBX', 'GBP')).filter((c) => c && c !== 'CHF'))];
  let fx = { CHF: 1 }, fxDate = '', fxErr = '';
  if (cur.length) { try { const f = await fetchFx(cur); fx = f.rates; fxDate = f.date; } catch (ex) { fxErr = ex.message; } }
  const m = mapDepotResult(raw, fx);
  const nCheck = m.positions.filter((p) => p.check).length;
  modal('Positionen prüfen', `<div class="card fc ${nCheck ? 'bad' : ''}"><b>${m.positions.length} Positionen ${esc(how)}</b><p class="muted">Gespeichert wird erst mit «Übernehmen» und danach mit «Speichern» im Depot. ${nCheck ? `<b>${nCheck} Zeilen mit «Währung prüfen»</b> sind nicht angehakt: Die Währung stand nicht klar im Text. ` : ''}Fremdwährungen werden mit dem EZB-Kurs${fxDate ? ' vom ' + esc(formatDate(fxDate)) : ''} in CHF umgerechnet; Währung und Wert kannst du ändern.${fxErr ? ' ' + esc(fxErr) : ''}</p>${m.warnings.map((w) => `<p class="bad">${esc(w)}</p>`).join('')}</div>
    <div class="avl">${m.positions.map((p, i) => `<div class="avr" data-i="${i}"><label class="avn"><input type="checkbox" class="pick" ${p.check ? '' : 'checked'} aria-label="Übernehmen"> <b>${esc(p.name)}</b><small class="muted">${esc(p.isin)}${p.qty != null ? (p.isin ? ' · ' : '') + p.qty + ' Stk.' : ''}</small>${p.check ? '<small class="bad">Währung prüfen</small>' : ''}${p.note ? `<small class="muted">${esc(p.note)}</small>` : ''}</label><input name="c" maxlength="3" aria-label="Währung" value="${esc(p.currency)}" style="width:4.5em;text-transform:uppercase" placeholder="Whg"><input name="v" inputmode="decimal" aria-label="Wert in CHF" value="${esc(amountToInput(p.value))}"></div>`).join('')}</div>
    <p class="err" id="ir-err" hidden></p><div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="ir-go">Übernehmen</button></div>`, (dlg, close) => {
    dlg.querySelector('#ir-go').addEventListener('click', () => {
      const out = [];
      for (const row of dlg.querySelectorAll('.avr')) {
        if (!row.querySelector('input.pick').checked) continue;
        const p = m.positions[+row.dataset.i], v = parseAmount(row.querySelector('[name=v]').value);
        if (v == null || v < 0) { const e = dlg.querySelector('#ir-err'); e.textContent = 'Ungültiger Wert bei «' + p.name + '».'; e.hidden = false; return; }
        out.push({ name: p.name, isin: p.isin, qty: p.qty, value: v, currency: row.querySelector('[name=c]').value.trim().toUpperCase() });
      }
      if (!out.length) { toast('Nichts gewählt.', 'err'); return; }
      close(true); onApply(out, m.name);
    });
  }, { wide: true });
}

/** Depot anlegen oder bearbeiten. */
export function openDepotDialog(id) {
  const s = store.get();
  const d = id ? getDepot(s, id) : null;
  const hist = d ? d.history.slice(-8).reverse() : [];
  const groups = groupPositions(s, 'depot').allGroups;
  const html = `<form id="df" novalidate>
    <label class="f"><span>Name</span><input name="name" value="${esc(d ? d.name : '')}" placeholder="z. B. Depot Bank A" required></label>
    <label class="f"><span>Bank / Anbieter</span><input name="bank" value="${esc(d ? d.bank : '')}" placeholder="optional"></label>
    <datalist id="dgroups">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="actions wrap"><button type="button" class="btn" id="d-shot">📷 Screenshot mit KI einlesen</button><button type="button" class="btn" id="d-text">📋 Text einfügen</button><button type="button" class="btn" id="d-add">+ Position</button><button type="button" class="btn" id="d-price">🔄 Kurse (KI)</button></div>
    <input type="file" id="d-file" accept="image/*" hidden>
    <div class="aibar" id="d-bar" hidden role="status"><span></span><i></i></div>
    <p class="err" id="d-err" role="alert" hidden></p><p class="hint" id="d-warn" hidden></p>
    <div id="d-pos" class="poslist">${d ? d.positions.map((p, i, a) => posRow(a.findIndex((x) => x.id === p.id) < i ? { ...p, id: uid() } : p)).join('') : ''}</div>
    <div class="row2"><label class="f"><span>Gesamtwert (CHF)</span><input name="value" inputmode="decimal" value="${d && d.value ? esc(amountToInput(d.value)) : ''}" placeholder="0.00"></label>
    <label class="f"><span>Stand per</span><input type="date" name="date" value="${todayISO()}"></label></div>
    <p class="muted" id="d-note">Mit Positionen ist der Gesamtwert ihre Summe, sonst trägst du ihn von Hand ein (z. B. einmal im Monat). Gruppe und Notiz pro Position sind frei, die Gruppe dient der Übersicht (z. B. «Kinder»).</p>
    ${hist.length ? `<details><summary class="muted">Verlauf</summary><table class="tbl pm"><tbody>${hist.map((h) => `<tr><td>${esc(formatDate(h.date))}</td><td class="num">${money(h.value)}</td></tr>`).join('')}</tbody></table></details>` : ''}
    <p class="err" id="derr" hidden></p>
    <div class="actions">${d ? '<button type="button" class="btn danger" id="d-del">Löschen</button>' : ''}<span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  return modal(d ? 'Depot bearbeiten' : 'Depot hinzufügen', html, (dlg, close) => {
    const f = dlg.querySelector('#df'), tb = dlg.querySelector('#d-pos'), valIn = f.elements.value;
    const err = (t) => { const p = dlg.querySelector('#derr'); p.textContent = t; p.hidden = false; };
    // Kurs pro Stück: von Hand gesetzt oder gespeichert; Fremdwährungs-Angaben des Kurses gelten nur, wenn er unverändert ist
    const pprice = (row, g) => { const v = parseAmount(g('ppr')); return v ? Math.abs(v) : 0; };
    const readPos = () => [...tb.querySelectorAll('.posrow')].map((row) => {
      const g = (n) => row.querySelector('[name=' + n + ']').value;
      const q = g('pqty').trim().replace(/['’\s]/g, '').replace(',', '.');
      const v = parseAmount(g('pval'));
      return { id: row.dataset.id, name: g('pname').trim(), qty: q === '' || isNaN(+q) ? null : +q, value: v == null ? 0 : Math.abs(v), isin: g('pisin'), group: g('pgroup'), currency: g('pcur'), note: g('pnote'), price: pprice(row, g), priceDate: row.dataset.pdate, priceSource: row.dataset.psrc, priceNative: pprice(row, g) === (+row.dataset.price || 0) ? +row.dataset.pnat || 0 : 0, priceCur: pprice(row, g) === (+row.dataset.price || 0) ? row.dataset.pcurx || '' : '', eodTicker: g('petk').trim().toUpperCase(), assetClass: g('pcls') };
    });
    const sync = () => {
      const has = tb.querySelector('.posrow');
      valIn.readOnly = !!has;
      if (has) valIn.value = amountToInput(readPos().reduce((n, p) => n + p.value, 0));
    };
    sync();
    tb.addEventListener('input', (e) => {
      // Anzahl × Kurs = Wert; wer den Wert direkt eingibt, bekommt den Kurs pro Stück angezeigt
      const row = e.target.closest('.posrow'), n = e.target.name;
      if (row && (n === 'pqty' || n === 'ppr' || n === 'pval')) {
        const g = (k) => row.querySelector('[name=' + k + ']');
        const q = Number(g('pqty').value.trim().replace(/['’\s]/g, '').replace(',', '.'));
        if (n === 'pval') { const v = parseAmount(g('pval').value); if (q > 0 && v > 0) g('ppr').value = amountToInput(Math.round(v / q)); }
        else { const t = posValue(q, pprice(row, (k) => g(k).value)); if (t != null) g('pval').value = amountToInput(t); }
      }
      sync();
      // Wer die ISIN ändert, will das Wertpapier wechseln: das alte Börsen-Symbol wird geleert, damit es neu gesucht wird
      if (e.target.name === 'pisin') { const row = e.target.closest('.posrow'), et = row.querySelector('[name=petk]'); if (et && row.dataset.etk0 && et.value.trim().toUpperCase() === row.dataset.etk0.toUpperCase()) et.value = ''; }
    });
    tb.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { e.target.closest('.posrow').remove(); sync(); } });
    dlg.querySelector('#d-add').addEventListener('click', () => { tb.insertAdjacentHTML('beforeend', posRow()); sync(); tb.lastElementChild.querySelector('input').focus(); });
    dlg.querySelector('#d-price').addEventListener('click', () => {
      const cur = readPos().map((p) => ({ ...p, depotName: f.elements.name.value }));
      openPriceReview(cur, (ups) => {
        for (const u of ups) {
          const row = tb.querySelector(`.posrow[data-id="${CSS.escape(u.posId)}"]`); if (!row) continue;
          row.querySelector('[name=pval]').value = amountToInput(u.value);
          row.dataset.price = u.price; row.dataset.pdate = u.date || ''; row.dataset.psrc = u.source || ''; if (u.ticker) { const et = row.querySelector('[name=petk]'); if (et) et.value = u.ticker; } if (u.isin) { const ii = row.querySelector('[name=pisin]'); if (ii && !ii.value.trim()) ii.value = u.isin; } row.dataset.pnat = u.native && u.cur && u.cur !== 'CHF' ? u.native : ''; row.dataset.pcurx = u.native && u.cur && u.cur !== 'CHF' ? u.cur : '';
        }
        sync();
        const w = dlg.querySelector('#d-warn'); w.textContent = ups.length + ' Kurse eingetragen (KI-Schätzung). Gespeichert wird erst mit «Speichern».'; w.hidden = false;
      });
    });

    const applyImported = (list, name) => {
      const old = readPos();
      const usedIds = new Set();
      tb.innerHTML = list.map((p) => { const o = old.find((x) => !usedIds.has(x.id) && ((p.isin && x.isin && x.isin.toUpperCase() === p.isin.toUpperCase()) || x.name.toLowerCase() === p.name.toLowerCase())); if (o) usedIds.add(o.id); return posRow({ ...p, ...(o ? { id: o.id, group: o.group, note: o.note } : {}) }); }).join('');
      if (name && !f.elements.name.value.trim()) f.elements.name.value = name;
      sync();
      const w = dlg.querySelector('#d-warn'); w.textContent = list.length + ' Positionen übernommen. Gruppe und Notiz bleiben bei gleichen Positionen erhalten. Gespeichert wird erst mit «Speichern».'; w.hidden = false;
    };
    dlg.querySelector('#d-text').addEventListener('click', () => {
      modal('Text einfügen', `<p class="muted">Positionen aus E-Banking, PDF oder Excel hier einfügen. Tabellen mit Tabulator oder Semikolon und Kopfzeile (Name, ISIN, Anzahl, Währung, Wert) lese ich ohne KI. Sonst geht der Text nur auf Knopfdruck an Google (Gemini).</p>
        <textarea id="tx-in" rows="9" style="width:100%" placeholder="Name;ISIN;Anzahl;Whg;Marktwert"></textarea>
        <p class="err" id="tx-err" role="alert" hidden></p><div class="aibar" id="tx-bar" hidden role="status"><span></span><i></i></div>
        <div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="tx-go">Lesen</button></div>`, (d2, c2) => {
        const go = d2.querySelector('#tx-go'), er = d2.querySelector('#tx-err'), bar2 = d2.querySelector('#tx-bar');
        go.addEventListener('click', async () => {
          const text = d2.querySelector('#tx-in').value.trim(); er.hidden = true;
          if (!text) { er.textContent = 'Bitte zuerst Text einfügen.'; er.hidden = false; return; }
          let raw = null, how = 'ohne KI gelesen';
          const t = parseTable(text);
          if (t.ok) raw = t.r;
          else {
            if (!ai.hasKey()) { er.textContent = 'Die Tabelle ist ohne KI nicht lesbar (Kopfzeile mit Name und Wert fehlt). Für die KI zuerst unter Mehr → Einstellungen den Schlüssel eingeben.'; er.hidden = false; return; }
            if (!localStorage.getItem(OK_TEXT)) {
              if (!await confirmDialog('Der eingefügte Text wird an Google (Gemini) gesendet, nur jetzt auf diesen Knopf. Er wird nicht gespeichert. Du siehst die gelesenen Positionen zuerst als Liste. Tipp: Namen und Kontonummern vorher löschen.', 'Verstanden', { title: 'Was an Google geht' })) return;
              localStorage.setItem(OK_TEXT, '1');
            }
            go.disabled = true; bar2.hidden = false;
            try { raw = await ai.generate([{ text: text.slice(0, 20000) }], { schema: DEPOT_SCHEMA, system: depotTextPrompt(), fast: true, maxTokens: 4000 }); how = 'von der KI gelesen'; }
            catch (ex) { er.textContent = ex.message; er.hidden = false; go.disabled = false; bar2.hidden = true; return; }
          }
          c2(true);
          await reviewImport(raw, how, applyImported);
        });
      }, { wide: true });
    });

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
        shot.disabled = false; bar.hidden = true;
        await reviewImport(r, 'im Screenshot gelesen (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)', applyImported);
      } catch (ex) { const p = dlg.querySelector('#d-err'); p.textContent = ex.message; p.hidden = false; }
      shot.disabled = false; bar.hidden = true;
    });

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const pos = readPos().filter((p) => p.name || p.value);
      const badIsin = pos.find((p) => p.isin && !validIsin(p.isin));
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
      toast(badIsin ? `Gespeichert. Die ISIN «${badIsin.isin}» sieht ungültig aus (Prüfziffer), bitte prüfen.` : 'Gespeichert.', badIsin ? 'err' : ''); close(true); rerender.fn();
    });
    const del = dlg.querySelector('#d-del');
    if (del) del.addEventListener('click', async () => {
      if (!await confirmDialog('Das Depot «' + d.name + '» mit allen Werten löschen? Das lässt sich mit «Rückgängig» zurücknehmen.', 'Löschen', { danger: true })) return;
      store.mutate((st) => deleteDepot(st, d.id)); toast('Depot gelöscht.', '', { label: 'Rückgängig', fn: () => store.undo() }); close(true); rerender.fn();
    });
  }, { wide: true });
}
