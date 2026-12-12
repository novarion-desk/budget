// Berichte: Ausgaben nach Kategorie, Einnahmen gegen Ausgaben, Verlauf des Vermögens, Alter des Geldes.
// Die Diagramme zeichnet charts.js (SVG, ohne Bibliothek). Hier werden Daten gewählt, Breite gemessen und Tippen behandelt.
import { esc } from './dom.js';
import * as store from './store.js';
import { PERIODS, periodMonths, trendMonths, spendingByCategory, topWithRest, incomeVsExpenses, netWorthSeries, periodTotals, ageOfMoney } from './reports.js';
import { tagTotals } from './tags.js';
import { totalSeries } from './depots.js';
import { filter } from './ui-tx.js';
import { barsH, groupedBars, lineChart } from './charts.js';
import { formatMonth, addMonths, currentMonth, todayISO, lastDayOfMonth } from './format.js';
import { actions, money, moneyCls, rerender, pageHead, listRow, icon, emptyHint, nav } from './ui-common.js';

export const rep = { period: 'quarter', end: currentMonth() };
const SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const shortMonth = (ym) => SHORT[+ym.slice(5, 7) - 1];

/** «Dezember 2026», «Okt – Dez 2026» oder «Dez 2025 – Feb 2026». */
export function periodLabel(months) {
  const a = months[0], b = months[months.length - 1];
  if (a === b) return formatMonth(a);
  if (a.slice(0, 4) === b.slice(0, 4)) return `${shortMonth(a)} – ${shortMonth(b)} ${b.slice(0, 4)}`;
  return `${shortMonth(a)} ${a.slice(0, 4)} – ${shortMonth(b)} ${b.slice(0, 4)}`;
}

let tagShown = null;
let shown = null;      // Daten des Kategorie-Diagramms für «Buchungen anzeigen»
let current = {};      // id -> { svg(width), detail(i), sel }
let ro = null, lastW = 0;

function tableHtml(head, rows) {
  return `<details class="tview"><summary>Als Tabelle anzeigen</summary><table class="chk-table"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
}
const chartCard = (id, title, desc, body, extra = '') => `<section class="card chartcard"><h2>${title}</h2><p class="pdesc">${desc}</p>${extra}${body}</section>`;
const chartBox = (id) => `<div class="chartbox" data-chart="${id}"></div><p class="chart-detail" data-detail="${id}" aria-live="polite">Tippe auf einen Wert für den genauen Betrag.</p>`;

export function renderReports(root) {
  const s = store.get();
  if (!s.accounts.length) { root.innerHTML = `<div class="page">${pageHead({ title: 'Berichte', desc: 'Wohin dein Geld fliesst' })}${emptyHint('Noch keine Daten', 'Berichte entstehen aus deinen Buchungen. Richte zuerst Konten ein oder lade unter Mehr die Demo-Daten.', 'Einrichtung starten', 'wizard')}</div>`; current = {}; return; }
  const months = periodMonths(rep.period, rep.end), tm = trendMonths(rep.period, rep.end);
  const label = periodLabel(months), tlabel = periodLabel(tm);
  const spend = spendingByCategory(s, months);
  const items = topWithRest(spend.items, 8);
  const tot = periodTotals(s, months);
  const ie = incomeVsExpenses(s, tm);
  const nw = netWorthSeries(s, tm);
  const asOf = rep.end >= currentMonth() ? todayISO() : lastDayOfMonth(rep.end);
  const age = ageOfMoney(s, asOf);
  current = {};

  let cat;
  if (!items.length) cat = '<p class="empty small">Keine Ausgaben in diesem Zeitraum.</p>';
  else {
    current.cat = {
      svg: (w) => barsH(items.map((i) => ({ label: i.name, value: i.amount })), { width: w }),
      detail: (i) => `<b>${esc(items[i].name)}</b>&nbsp;· CHF ${money(items[i].amount)} · ${Math.round((items[i].amount / spend.total) * 100)} % der Ausgaben${items[i].groupName ? ' · ' + esc(items[i].groupName) : ''} <button class="btn small" data-act="rep-show" data-i="${i}">Buchungen anzeigen</button>`
    };
    shown = { items, spendItems: spend.items, from: months[0] + '-01', to: lastDayOfMonth(months[months.length - 1]), label };
    cat = chartBox('cat') + tableHtml(['Kategorie', 'CHF', 'Anteil'], items.map((i) => [esc(i.name), money(i.amount), Math.round((i.amount / spend.total) * 100) + ' %']));
  }

  let inex;
  if (!ie.some((r) => r.income || r.expenses)) inex = '<p class="empty small">Keine Einnahmen oder Ausgaben in diesem Zeitraum.</p>';
  else {
    current.ie = {
      svg: (w) => groupedBars(ie.map((r) => ({ label: shortMonth(r.month), a: Math.max(0, r.income), b: Math.max(0, r.expenses) })), { width: w }),
      detail: (i) => `<span><b>${formatMonth(ie[i].month)}</b>&nbsp;· Einnahmen CHF ${money(ie[i].income)} · Ausgaben CHF ${money(ie[i].expenses)} · Saldo <span class="${moneyCls(ie[i].net)}">CHF ${money(ie[i].net)}</span></span>`
    };
    inex = `<div class="legend" aria-hidden="true"><span><i class="k1"></i>Einnahmen</span><span><i class="k2"></i>Ausgaben</span></div>` + chartBox('ie') +
      tableHtml(['Monat', 'Einnahmen', 'Ausgaben', 'Saldo'], ie.map((r) => [formatMonth(r.month), money(r.income), money(r.expenses), `<span class="${moneyCls(r.net)}">${money(r.net)}</span>`]));
  }

  let line;
  if (!nw.some((p) => p.total)) line = '<p class="empty small">Noch kein Vermögen auf Budget-Konten.</p>';
  else {
    current.nw = {
      svg: (w) => lineChart(nw.map((p) => ({ label: shortMonth(p.month), value: p.total })), { width: w }),
      detail: (i) => `<span><b>Ende ${formatMonth(nw[i].month)}</b>&nbsp;· CHF ${money(nw[i].total)}</span>`
    };
    line = chartBox('nw') + tableHtml(['Monatsende', 'CHF'], nw.map((p) => [formatMonth(p.month), money(p.total)]));
  }

  let tw = '';
  if ((s.depots || []).some((d) => !d.closed)) {
    const ts = totalSeries(s, tm);
    current.tw = {
      svg: (w) => lineChart(ts.map((p) => ({ label: shortMonth(p.month), value: p.total })), { width: w }),
      detail: (i) => `<span><b>Ende ${formatMonth(ts[i].month)}</b>&nbsp;· Konten CHF ${money(ts[i].accounts)} · Depots CHF ${money(ts[i].depots)} · Gesamt CHF ${money(ts[i].total)}</span>`
    };
    tw = chartCard('tw', 'Gesamtvermögen (Konten + Depots)', `Stand am Monatsende, ${esc(tlabel)}`, chartBox('tw') + tableHtml(['Monatsende', 'Konten', 'Depots', 'Gesamt'], ts.map((p) => [formatMonth(p.month), money(p.accounts), money(p.depots), money(p.total)])));
  }

  const tg = tagTotals(s, months).slice(0, 12);
  const tagCard = tg.length ? `<section class="card chartcard"><h2>Stichwörter</h2><p class="pdesc">Ausgaben mit #Stichwort in der Notiz, ${esc(label)}</p><div class="list">${tg.map((x) => listRow({ icon: 'folder', tone: 'berichte', title: '#' + esc(x.tag), desc: x.count + ' Buchungen', value: money(x.amount), act: 'rep-tag', id: x.tag })).join('')}</div></section>` : '';
  tagShown = { from: months[0] + '-01', to: lastDayOfMonth(months[months.length - 1]), label };

  root.innerHTML = `<div class="page">${pageHead({ title: 'Berichte', desc: 'Wohin dein Geld fliesst und wie es sich entwickelt', actions: '<button class="btn small" data-act="ai-ask">✨ Frag dein Budget</button><button class="btn small" data-act="ai-review">✨ Rückblick</button>' })}
    <div class="seg" role="radiogroup" aria-label="Zeitraum">${Object.entries(PERIODS).map(([k, v]) => `<label><input type="radio" name="rperiod" value="${k}"${k === rep.period ? ' checked' : ''}><span>${v.label}</span></label>`).join('')}</div>
    <div class="monthbar"><button class="icon" data-act="rep-prev" aria-label="Früherer Zeitraum">${icon('back')}</button><h2>${esc(label)}</h2>
      ${rep.end !== currentMonth() ? '<button class="btn small" data-act="rep-today">Heute</button>' : ''}<button class="icon" data-act="rep-next" aria-label="Späterer Zeitraum">${icon('chev')}</button></div>
    <div class="stats"><div class="stat"><small>Einnahmen</small><b>${money(tot.income)}</b></div><div class="stat"><small>Ausgaben</small><b>${money(tot.expenses)}</b></div><div class="stat"><small>Saldo</small><b class="${moneyCls(tot.net)}">${money(tot.net)}</b></div></div>
    ${chartCard('cat', 'Ausgaben nach Kategorie', `${esc(label)} · CHF ${money(spend.total)}`, cat)}
    ${chartCard('ie', 'Einnahmen gegen Ausgaben', `Pro Monat, ${esc(tlabel)}`, inex)}
    ${chartCard('nw', 'Vermögen auf Budget-Konten', `Stand am Monatsende, ${esc(tlabel)}`, line)}
    ${tw}
    ${tagCard}
    <div class="card list">${listRow({ icon: 'clock', tone: 'berichte', title: 'Alter des Geldes', desc: age.days == null ? 'Noch zu wenig Daten: es braucht Einnahmen und danach Ausgaben' : `Durchschnitt der letzten ${age.samples} Ausgaben, älteste Franken zuerst`, value: age.days == null ? '–' : `${age.days} ${age.days === 1 ? 'Tag' : 'Tage'}` })}</div>
    <p class="hint">Einnahmen und Ausgaben zählen nur Konten im Budget. Startsalden und Überweisungen zwischen Budget-Konten sind keine Einnahmen oder Ausgaben. Rückerstattungen verringern die Ausgabe der Kategorie.</p></div>`;

  const page = root.querySelector('.page');
  page.addEventListener('change', (e) => { if (e.target.name === 'rperiod') { rep.period = e.target.value; rerender.fn(); } });
  page.addEventListener('click', (e) => { const m = e.target.closest('.ch .mark'); if (m) select(m); });
  page.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.ch .mark')) { e.preventDefault(); select(e.target); } });
  drawCharts(page);
  ro?.disconnect();
  lastW = Math.floor(page.querySelector('.chartbox')?.clientWidth || 0);
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => { const w = Math.floor(page.querySelector('.chartbox')?.clientWidth || 0); if (w && Math.abs(w - lastW) > 1) { lastW = w; drawCharts(page); } });
    ro.observe(page);
  }
}

function drawCharts(page) {
  for (const box of page.querySelectorAll('.chartbox')) {
    const c = current[box.dataset.chart];
    if (!c) continue;
    box.innerHTML = c.svg(Math.floor(box.clientWidth) || 320);
    if (c.sel != null) mark(box, box.dataset.chart, c.sel);
  }
}

function mark(box, id, i) {
  const svg = box.querySelector('svg');
  box.querySelectorAll('.mark.sel').forEach((m) => m.classList.remove('sel'));
  svg.classList.add('has-sel');
  box.querySelector(`.mark[data-i="${i}"]`)?.classList.add('sel');
  const d = box.parentElement.querySelector(`[data-detail="${id}"]`);
  if (d) d.innerHTML = current[id].detail(i);
}
function select(m) {
  const box = m.closest('.chartbox');
  const id = box.dataset.chart, i = +m.dataset.i;
  current[id].sel = i;
  mark(box, id, i);
}

const step = () => PERIODS[rep.period].months;
actions['rep-prev'] = () => { rep.end = addMonths(rep.end, -step()); rerender.fn(); };
actions['rep-next'] = () => { rep.end = addMonths(rep.end, step()); rerender.fn(); };
actions['rep-today'] = () => { rep.end = currentMonth(); rerender.fn(); };

actions['rep-show'] = (el) => {
  if (!shown) return;
  const it = shown.items[+el.dataset.i];
  if (!it) return;
  const ids = it.rest ? shown.spendItems.filter((x) => !shown.items.some((y) => y.categoryId === x.categoryId)).map((x) => x.categoryId) : [it.categoryId];
  Object.assign(filter, { q: '', month: '', accountId: '', type: '', categoryId: '', limit: 100, from: shown.from, to: shown.to, ids, label: it.name + ', ' + shown.label });
  nav.go('#buchungen');
};
actions['rep-tag'] = (el) => {
  if (!tagShown) return;
  Object.assign(filter, { q: '', month: '', accountId: '', type: '', categoryId: '', limit: 100, from: tagShown.from, to: tagShown.to, ids: null, tag: el.dataset.id, label: '#' + el.dataset.id + ', ' + tagShown.label });
  nav.go('#buchungen');
};
