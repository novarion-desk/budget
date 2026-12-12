// Budget-Ansicht: Zu verteilen, Monatstabelle (Zugewiesen / Aktivität / Verfügbar), Geld verschieben.
import { esc, modal, toast, choiceDialog, promptDialog, $, $$ } from './dom.js';
import * as store from './store.js';
import { addCategory, monthView, setAssigned, setAssignedScoped, applyRecurring, recurringPending, moveMoney, movedCorrectionsPreview, moveCorrectionsToIncome, getSubs, setSubs, subTotals, previewSetAvailable, setAvailable, getCategory, previousMonthRows, applyPreviousMonth, addGroup } from './model.js';
import { formatMonth, addMonths, currentMonth, parseAmount, amountToInput, lastDayOfMonth } from './format.js';
import { actions, money, moneyCls, categoryOptions, reconcileReminderHtml, backupReminderHtml, emptyHint, focusNext, rerender, nav, pageHead, icon } from './ui-common.js';
import { ageOfMoney } from './reports.js';
import { filter, txListHtml, openTxDialog } from './ui-tx.js';
import { goalStatus, goalSummary } from './goals.js';
import { goalRowHtml, goalSummaryHtml, ctx as goalCtx } from './ui-goals.js';
import { dueScheduled } from './scheduled.js';
import { forecastMonth } from './forecast.js';
import { averageSpending, AVG_PERIODS } from './average.js';
import { todayISO } from './format.js';

export const view = { month: currentMonth(), selected: '', subsOpen: new Set() };

/** Prognose «Reicht es bis Monatsende?» für den laufenden Monat. */
function forecastHtml(s, m) {
  if (m !== currentMonth()) return '';
  const f = forecastMonth(s, todayISO());
  if (!f.categories.length) return '';
  const o = f.overall, d = (n) => String(n).padStart(2, '0');
  const verdict = o.ok ? `Ja, es bleiben ca. CHF ${money(o.reserve)}` : `Knapp, es fehlen ca. CHF ${money(-o.reserve)}`;
  const risk = f.atRisk.slice(0, 5).map((c) => `<li><b>${esc(c.name)}</b>: ${c.runOutDay ? `reicht bis ca. ${d(c.runOutDay)}.${m.slice(5, 7)}.` : 'Termine übersteigen das Budget'}, am Monatsende CHF ${money(c.projectedEnd)}</li>`).join('');
  const rows = f.categories.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${money(c.available)}</td><td class="num">${money(c.expected)}</td><td class="num ${moneyCls(c.projectedEnd)}">${money(c.projectedEnd)}</td></tr>`).join('');
  return `<details class="fc fc1 ${o.ok ? 'ok' : 'bad'}"><summary><b>Reicht es bis Monatsende?</b> ${verdict}</summary>${risk ? `<ul class="fcl">${risk}</ul>` : ''}
    <p class="muted">${f.daysLeft} Tage übrig</p><table class="tbl pm"><thead><tr><th></th><th class="num">Verfügbar</th><th class="num">Erwartet</th><th class="num">Am Ende</th></tr></thead><tbody>${rows}</tbody></table>
    <small class="muted">Schätzung: bisheriges Tempo bei variablen Kategorien plus noch geplante Buchungen.</small></details>`;
}

function rtaBox(v) {
  const t = v.toAssign;
  const cls = t === 0 ? 'ok' : t > 0 ? 'warn' : 'bad';
  const msg = t === 0 ? 'Jeder Franken hat einen Job.' : t > 0 ? 'Noch Geld zu verteilen.' : 'Mehr zugewiesen als vorhanden. Bitte Zuweisungen senken.';
  const later = v.assignedLater ? `<small>Davon in späteren Monaten bereits zugewiesen: CHF ${money(v.assignedLater)}</small>` : '';
  return `<div class="rta ${cls}" role="status"><span class="l">Zu verteilen</span><b>CHF ${money(t)}</b><small>${msg}</small>${later}</div>`;
}

/** «Alter des Geldes» als Chip unter «Zu verteilen» (abschaltbar unter Mehr → Darstellung). */
function ageChip(s, m) {
  if (s.settings.showAge === false) return '';
  const asOf = m >= currentMonth() ? todayISO() : lastDayOfMonth(m);
  const a = ageOfMoney(s, asOf);
  if (a.days == null) return '';
  return `<div class="chips"><a class="chip" href="#berichte" title="Durchschnittliches Alter der zuletzt ausgegebenen Franken">${icon('clock')}Alter des Geldes <b>${a.days} ${a.days === 1 ? 'Tag' : 'Tage'}</b></a></div>`;
}

export function renderBudget(root) {
  const s = store.get();
  if (!s.accounts.length && !s.categories.length) {
    root.innerHTML = `<div class="page">${emptyHint('Willkommen', 'Richte zuerst deine Konten und Startsalden ein. Danach verteilst du dein Geld auf Kategorien.', 'Einrichtung starten', 'wizard')}</div>`;
    return;
  }
  const m = view.month;
  goalCtx.month = m;
  const v = monthView(s, m);
  const gsum = goalSummary(s, m, v);
  const due = dueScheduled(s, todayISO());
  const groups = [...s.groups].sort((a, b) => a.sort - b.sort);
  let rows = '';
  let tAsg = 0, tAct = 0, tAv = 0;
  const sel = view.selected ? getCategory(s, view.selected) : null;
  // Menü direkt unter der angetippten Zeile: die Zeile bleibt an ihrem Platz, ein zweiter Tipp schliesst das Menü wieder.
  const subBlock = (c) => {
    const rowsS = subTotals(s, m, c.id);
    if (!getSubs(s, c.id).length && !rowsS.some((r) => r.name)) return '';
    const open = view.subsOpen.has(c.id);
    const body = open ? rowsS.map((r) => `<div class="subrow"><span>${r.name ? esc(r.name) : '<i>Ohne Unterpunkt</i>'}</span><span class="${moneyCls(r.activity)}">${r.activity ? money(r.activity) : '–'}</span></div>`).join('') : '';
    return `<div class="subs"><button class="subtog" data-act="subs-toggle" data-id="${c.id}" aria-expanded="${open}">${open ? '▾' : '▸'} Unterpunkte (${rowsS.filter((r) => r.name).length})</button>${body}</div>`;
  };
  let barShown = false;
  const selBar = (c) => { if (!sel || sel.id !== c.id || barShown) return ''; barShown = true; return `<div class="selbar card"><b>${esc(sel.name)}</b><span class="tools">
        <button class="btn small" data-act="c-rename" data-id="${sel.id}">Umbenennen</button>
        <button class="btn small" data-act="c-fav" data-id="${sel.id}">${(s.settings.favorites || []).includes(sel.id) ? '★ Favorit' : '☆ Favorit'}</button>
        <button class="btn small" data-act="c-subs" data-id="${sel.id}">Unterpunkte</button>
        <button class="btn small" data-act="c-goal" data-id="${sel.id}">Ziel</button>
        <button class="btn small" data-act="c-account" data-id="${sel.id}">Konto</button>
        <button class="btn small danger" data-act="c-del" data-id="${sel.id}">Löschen</button>
        <button class="btn small" data-act="sel-cat" data-id="">Schliessen</button></span></div>`; };
  const catRow = (c, pre = '') => {
    const a = v.assigned[c.id] || 0, ac = v.activity[c.id] || 0, av = v.available[c.id] || 0;
    const over = av < 0;
    return `<div class="crow${view.selected === c.id ? ' sel' : ''}${over ? ' over' : ''}" role="row">
        <button class="cname" data-act="sel-cat" data-id="${c.id}" title="Buchungen dieser Kategorie anzeigen">${esc(c.name)}${c.hidden ? ' <small>(ausgeblendet)</small>' : ''}${ac ? `<span class="mact">Aktivität ${money(ac)}</span>` : ''}</button>
        <input class="amt" inputmode="decimal" data-fk="${pre}a-${c.id}" data-cat="${c.id}" aria-label="Zugewiesen ${esc(c.name)}" value="${a ? esc(amountToInput(a)) : ''}" placeholder="0.00">
        <span class="act ${moneyCls(ac)}" data-label="Aktivität">${ac ? money(ac) : '–'}</span>
        <button class="avail ${over ? 'neg' : av > 0 ? 'pos' : 'zero'}" data-act="move" data-id="${c.id}" data-label="Verfügbar" aria-label="Verfügbar ändern ${esc(c.name)}">${money(av)}</button>
        ${c.goal && !c.hidden ? goalRowHtml({ ...goalStatus(s, m, c.id, v), category: c }) : ''}</div>${subBlock(c)}${selBar(c)}`;
  };
  const favs = (s.settings.favorites || []).map((id) => getCategory(s, id)).filter((c) => c && !c.hidden);
  if (favs.length) rows += `<div class="grow-h fav" role="row"><b>★ Favoriten</b><span></span><span></span><span></span></div>${favs.map((c) => catRow(c, 'f')).join('')}`;
  for (const g of groups) {
    const cats = s.categories.filter((c) => c.groupId === g.id).sort((a, b) => a.sort - b.sort)
      .filter((c) => !c.hidden || v.assigned[c.id] || v.activity[c.id] || v.available[c.id]);
    if (!cats.length || (g.hidden && !cats.some((c) => v.assigned[c.id] || v.activity[c.id] || v.available[c.id]))) continue;
    let ga = 0, gc = 0, gv = 0;
    const crow = cats.map((c) => {
      const a = v.assigned[c.id] || 0, ac = v.activity[c.id] || 0, av = v.available[c.id] || 0;
      ga += a; gc += ac; gv += av;
      const over = av < 0;
      return `<div class="crow${view.selected === c.id ? ' sel' : ''}${over ? ' over' : ''}" role="row">
        <button class="cname" data-act="sel-cat" data-id="${c.id}" title="Buchungen dieser Kategorie anzeigen">${esc(c.name)}${c.hidden ? ' <small>(ausgeblendet)</small>' : ''}${ac ? `<span class="mact">Aktivität ${money(ac)}</span>` : ''}</button>
        <input class="amt" inputmode="decimal" data-fk="a-${c.id}" data-cat="${c.id}" aria-label="Zugewiesen ${esc(c.name)}" value="${a ? esc(amountToInput(a)) : ''}" placeholder="0.00">
        <span class="act ${moneyCls(ac)}" data-label="Aktivität">${ac ? money(ac) : '–'}</span>
        <button class="avail ${over ? 'neg' : av > 0 ? 'pos' : 'zero'}" data-act="move" data-id="${c.id}" data-label="Verfügbar" aria-label="Verfügbar ändern ${esc(c.name)}">${money(av)}</button>
        ${c.goal && !c.hidden ? goalRowHtml({ ...goalStatus(s, m, c.id, v), category: c }) : ''}</div>${subBlock(c)}${selBar(c)}`;
    }).join('');
    tAsg += ga; tAct += gc; tAv += gv;
    rows += `<div class="grow-h" role="row"><b>${esc(g.name)}</b><span>${money(ga)}</span><span>${money(gc)}</span><span>${money(gv)}</span></div>${crow}`;
  }
  const txs = txListHtml(s, { month: m, categoryId: view.selected, limit: 60, q: '' }, { compact: true });
  root.innerHTML = `<div class="split">
    <section class="pane budget">
      ${pageHead({ title: 'Budget', desc: 'Gib jedem Franken einen Job' })}
      <div class="monthbar"><button class="icon" data-act="prev-month" aria-label="Vormonat">${icon('back')}</button>
        <h2>${formatMonth(m)}</h2>${m !== currentMonth() ? '<button class="btn small" data-act="this-month">Heute</button>' : ''}
        <button class="btn small" data-act="copy-prev" title="Vom Vormonat übernehmen">Vormonat holen</button>
        <button class="btn small" data-act="avg-budget" title="Durchschnitt der letzten Monate als Vorschlag">Schnitt</button>
        <button class="icon" data-act="next-month" aria-label="Folgemonat">${icon('chev')}</button></div>
      ${due.length ? `<button class="banner" data-act="open-due">${due.length === 1 ? '1 geplante Buchung ist' : due.length + ' geplante Buchungen sind'} fällig. Jetzt prüfen</button>` : ''}
      ${(() => { const cp = movedCorrectionsPreview(s); return cp.count ? `<button class="banner" data-act="fix-corrections">${cp.count === 1 ? '1 Korrekturbuchung liegt' : cp.count + ' Korrekturbuchungen liegen'} in «Nicht erfasst» (CHF ${money(cp.sum)}). Nach «Zu verteilen» verschieben</button>` : ''; })()}
      ${rtaBox(v)}
      ${ageChip(s, m)}
      ${backupReminderHtml(s)}${reconcileReminderHtml(s)}
      ${goalSummaryHtml(gsum, m)}
      <div class="tbl" role="table">
        <div class="thead" role="row"><span>Kategorie</span><span>Zugewiesen</span><span>Aktivität</span><span>Verfügbar</span></div>
        ${rows || '<div class="empty small"><p>Keine Kategorien. Unter Mehr → Kategorien anlegen.</p></div>'}
        <div class="tfoot" role="row"><b>Total</b><span>${money(tAsg)}</span><span>${money(tAct)}</span><span>${money(tAv)}</span></div>
      </div>
      ${forecastHtml(s, m)}
      <p><button class="btn small" data-act="add-group-budget">+ Gruppe hinzufügen</button> <button class="btn small" data-act="add-cat-budget">+ Kategorie hinzufügen</button> <button class="btn small" data-act="goto-categories">Alle Kategorien verwalten</button></p>
      <button class="btn mobile-only" data-act="to-list">Buchungen ${formatMonth(m)} anzeigen</button>
      <p class="hint">Tipp: In «Zugewiesen» tippen und den Betrag eingeben. Mit ↑ ↓ oder Enter springst du zur nächsten Zeile. Ein Tipp auf «Verfügbar» ändert den Betrag (die Zuteilung dieses Monats passt sich an) oder verschiebt Geld zwischen Kategorien. Ein Minus bleibt im Folgemonat bestehen. Sparziele setzt du unter Mehr → Kategorien (🎯) oder mit einem Tipp auf den Balken.</p>
    </section>
    <aside class="pane txs"><div class="pane-h"><h2>Buchungen ${formatMonth(m)}${sel ? ' · ' + esc(sel.name) : ''}</h2>${sel ? '<button class="btn small" data-act="sel-cat" data-id="">Alle</button>' : ''}</div>${txs}</aside>
  </div>`;
}

// ---- Aktionen
actions['prev-month'] = () => { view.month = addMonths(view.month, -1); fillRecurring(); rerender.fn(); };
const fillRecurring = () => { if (recurringPending(store.get(), view.month)) store.mutate((st) => applyRecurring(st, view.month)); };
actions['next-month'] = () => { view.month = addMonths(view.month, 1); fillRecurring(); rerender.fn(); };
actions['add-cat-budget'] = async () => {
  const s = store.get(), groups = [...s.groups].sort((a, b) => a.sort - b.sort);
  if (!groups.length) return toast('Bitte zuerst unter Mehr → Kategorien eine Gruppe anlegen.', 'err');
  const r = await modal('Neue Kategorie', `<form id="nc" data-autosave><label class="f"><span>Name</span><input name="n" autofocus required placeholder="z. B. Ferien"></label>
    <label class="f"><span>Gruppe</span><select name="g">${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Anlegen</button></div></form>`,
    (d, close) => d.querySelector('#nc').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; if (f.n.value.trim()) close({ n: f.n.value, g: f.g.value }); }));
  if (!r) return;
  try { store.mutate((st) => addCategory(st, r.g, r.n)); toast('Kategorie angelegt.'); } catch (e) { toast(e.message, 'err'); }
};
actions['add-group-budget'] = async () => {
  const n = await promptDialog('Neue Gruppe', 'Name', '', 'Anlegen');
  if (!n || !n.trim()) return;
  try { store.mutate((st) => addGroup(st, n)); toast('Gruppe angelegt.', '', { label: 'Rückgängig', fn: () => store.undo() }); } catch (e) { toast(e.message, 'err'); }
};
actions['goto-categories'] = () => nav.go('#kategorien');
actions['this-month'] = () => { view.month = currentMonth(); rerender.fn(); };
actions['sel-cat'] = (el) => { view.selected = view.selected === el.dataset.id ? '' : el.dataset.id; rerender.fn(); };
actions['fix-corrections'] = async () => {
  const cp = movedCorrectionsPreview(store.get());
  if (!cp.count) return;
  const go = await choiceDialog('Korrekturen nach «Zu verteilen»', `${cp.count === 1 ? 'Eine Korrekturbuchung' : cp.count + ' Korrekturbuchungen'} (zusammen CHF ${money(cp.sum)}) liegen in der Kategorie «Nicht erfasst». Sie werden zu «Einnahme (zu verteilen)»: «Zu verteilen» ${cp.sum >= 0 ? 'steigt' : 'sinkt'} um CHF ${money(Math.abs(cp.sum))}, «Nicht erfasst» wird um denselben Betrag kleiner. Kontostände und Beträge der Buchungen bleiben gleich. Rückgängig geht.`, [{ value: 'ok', label: 'Verschieben', kind: 'primary' }, { value: '', label: 'Abbrechen' }]);
  if (go !== 'ok') return;
  store.mutate((st) => moveCorrectionsToIncome(st));
  toast('Verschoben.', '', { label: 'Rückgängig', fn: () => store.undo() });
};
actions['subs-toggle'] = (el) => { const id = el.dataset.id; if (view.subsOpen.has(id)) view.subsOpen.delete(id); else view.subsOpen.add(id); rerender.fn(); };
actions['c-subs'] = async (el) => {
  const id = el.dataset.id, s0 = store.get(), c = getCategory(s0, id);
  if (!c) return;
  const r = await modal(c.name + ': Unterpunkte', `<form id="sbf" data-autosave novalidate>
    <p class="muted">Ein Unterpunkt pro Zeile, z. B. Benzin und Zug unter Transport. Beim Erfassen wählst du einen davon. Das Budget bleibt pro Kategorie, die Unterpunkte zeigen nur die Summe der Ausgaben. Bereits erfasste Buchungen behalten ihre Beschriftung.</p>
    <label class="f"><span>Unterpunkte</span><textarea name="t" rows="6" placeholder="Benzin&#10;Zug">${esc(getSubs(s0, id).join('\n'))}</textarea></label>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`,
    (d, close) => d.querySelector('#sbf').addEventListener('submit', (e) => { e.preventDefault(); close({ t: e.target.elements.t.value }); }));
  if (!r) return;
  try { store.mutate((st) => setSubs(st, id, r.t.split('\n'))); view.subsOpen.add(id); toast('Unterpunkte gespeichert.', '', { label: 'Rückgängig', fn: () => store.undo() }); } catch (e) { toast(e.message, 'err'); }
};
actions['to-list'] = () => { filter.month = view.month; filter.categoryId = view.selected; filter.q = ''; filter.accountId = ''; filter.limit = 100; nav.go('#buchungen'); };
actions['copy-prev'] = async () => {
  const m = view.month, s = store.get();
  const rows = previousMonthRows(s, m);
  if (!rows.length) return toast('Im Vormonat gab es nichts zu übernehmen.');
  const html = `<form id="pm" novalidate>
    <p class="hint">Vormonat ${formatMonth(addMonths(m, -1))}. Gewählte Kategorien werden in ${formatMonth(m)} ersetzt.</p>
    <div class="seg"><label><input type="radio" name="mode" value="assigned" checked> Budget des Vormonats</label>
    <label><input type="radio" name="mode" value="spent"> Effektive Ausgaben</label></div>
    <div class="tbl pm"><div class="thead"><span><input type="checkbox" id="pm-all" checked aria-label="Alle"> Kategorie</span><span>Zugewiesen</span><span>Aktivität</span><span>Verfügbar</span></div>
    ${rows.map((r) => `<label class="trow"><span><input type="checkbox" name="c" value="${r.id}" checked> ${esc(r.name)}</span><span>${money(r.assigned)}</span><span>${money(r.activity)}</span><span>${money(r.available)}</span></label>`).join('')}</div>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Übernehmen</button></div></form>`;
  await modal('Vom Vormonat holen', html, (d, close) => {
    const f = d.querySelector('#pm');
    d.querySelector('#pm-all').addEventListener('change', (e) => f.querySelectorAll('[name=c]').forEach((i) => { i.checked = e.target.checked; }));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const ids = [...f.querySelectorAll('[name=c]:checked')].map((i) => i.value);
      if (!ids.length) return toast('Keine Kategorie gewählt.', 'err');
      let n = 0;
      store.mutate((st) => { n = applyPreviousMonth(st, m, f.elements.mode.value, ids); });
      close(true);
      toast(n ? `${n} Kategorien übernommen.` : 'Nichts zu übernehmen.', '', { label: 'Rückgängig', fn: () => store.undo() });
    });
  }, { wide: true });
};
actions['avg-budget'] = async () => {
  const m = view.month;
  let n = 3;
  const body = (d) => {
    const s = store.get(), r = averageSpending(s, m, n);
    const f = d.querySelector('#avf');
    if (!r.rows.length) { f.querySelector('#avbody').innerHTML = '<p class="muted">Noch keine Ausgaben in den Monaten davor. Der Schnitt braucht abgeschlossene Monate mit Buchungen.</p>'; f.querySelector('#avgo').disabled = true; return; }
    f.querySelector('#avgo').disabled = false;
    f.querySelector('#avbody').innerHTML = `<p class="hint">Durchschnitt aus ${r.months.length} ${r.months.length === 1 ? 'Monat' : 'Monaten'} (${formatMonth(r.months[0])}${r.months.length > 1 ? ' bis ' + formatMonth(r.months[r.months.length - 1]) : ''}). Der Vorschlag ist auf CHF 5 aufgerundet, du kannst ihn ändern. Gewählte Kategorien werden in ${formatMonth(m)} gesetzt.</p>
      <label class="avall"><input type="checkbox" id="av-all" checked> Alle</label><div class="avl">${r.rows.map((x) => `<div class="avr" data-id="${x.categoryId}"><label class="avn"><input type="checkbox" class="pick" ${x.suggested !== x.assigned ? 'checked' : ''} aria-label="Übernehmen"> <b>${esc(x.name)}</b><small class="muted">Schnitt ${money(x.avg)} · jetzt ${money(x.assigned)}</small></label><input name="v" inputmode="decimal" aria-label="Vorschlag" value="${esc(amountToInput(x.suggested))}"></div>`).join('')}</div>`;
    f.querySelector('#av-all').addEventListener('change', (e) => f.querySelectorAll('input.pick').forEach((i) => { i.checked = e.target.checked; }));
  };
  await modal('Schnitt als Budget', `<form id="avf" novalidate><div class="seg" role="radiogroup" aria-label="Zeitraum">${AVG_PERIODS.map((k) => `<label><input type="radio" name="n" value="${k}"${k === n ? ' checked' : ''}><span>${k} Monate</span></label>`).join('')}</div>
    <div id="avbody"></div><div class="actions"><span class="grow"></span><button class="btn primary" type="submit" id="avgo">Übernehmen</button></div></form>`, (d, close) => {
    const f = d.querySelector('#avf');
    body(d);
    f.addEventListener('change', (e) => { if (e.target.name === 'n') { n = +e.target.value; body(d); } });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const picks = [...f.querySelectorAll('.avr')].filter((tr) => tr.querySelector('input.pick').checked).map((tr) => { const c = parseAmount(tr.querySelector('[name=v]').value); return { id: tr.dataset.id, cents: c == null ? null : Math.max(0, c) }; });
      if (!picks.length) return toast('Keine Kategorie gewählt.', 'err');
      if (picks.some((p) => p.cents == null)) return toast('Ungültiger Betrag.', 'err');
      store.mutate((st) => { for (const p of picks) setAssigned(st, m, p.id, p.cents); });
      close(true);
      toast(`${picks.length} Kategorien gesetzt.`, '', { label: 'Rückgängig', fn: () => store.undo() });
    });
  }, { wide: true });
};
actions.wizard = () => import('./wizard.js').then((w) => w.openWizard());
actions.move = (el) => openAvailDialog(el.dataset.id);

/** Tipp auf «Verfügbar»: neuen Betrag eintippen. Die Zuteilung des Monats ändert sich um die Differenz, keine Buchung. */
export async function openAvailDialog(catId) {
  const s = store.get(), m = view.month, c = getCategory(s, catId);
  const av = monthView(s, m).available[catId] || 0;
  const html = `<form id="av1" data-autosave novalidate>
    <p class="muted">Aktuell verfügbar: CHF ${money(av)}. Die App passt die Zuteilung im ${formatMonth(m)} um die Differenz an. «Zu verteilen» ändert sich um denselben Betrag. Kontostände bleiben gleich, es entsteht keine Buchung.</p>
    <label class="f"><span>Neu verfügbar (CHF)</span><input name="v" inputmode="decimal" autofocus value="${esc(amountToInput(av))}"></label>
    <p class="err" id="av1err" hidden></p>
    <p class="hint">Stimmt das Gesamtgeld nicht mit der Bank überein? Dann nicht hier, sondern beim Konto «Kontostand korrigieren». <a href="#konten" data-close>Zu den Konten</a></p>
    <div class="actions"><button type="button" class="btn" id="av1mv">Geld verschieben</button><span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  const r = await modal(c.name + ': Verfügbar ändern', html, (d, close) => {
    const f = d.querySelector('#av1');
    d.querySelector('#av1mv').addEventListener('click', () => close('move'));
    d.querySelector('[data-close]').addEventListener('click', () => close('konten'));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = parseAmount(f.elements.v.value);
      if (n == null) { const p = d.querySelector('#av1err'); p.textContent = 'Ungültiger Betrag. Beispiel: 250 oder 1\'234.50'; p.hidden = false; return; }
      close({ n });
    });
  });
  if (r === 'move') return openMoveDialog(catId);
  if (r === 'konten') return nav.go('#konten');
  if (!r || r.n == null) return;
  const pv = previewSetAvailable(store.get(), m, catId, r.n);
  if (!pv.diff) return;
  if (pv.toAssignAfter < 0) {
    const go = await choiceDialog('Zu wenig zum Verteilen', `«Zu verteilen» reicht nicht: Es würde auf CHF ${money(pv.toAssignAfter)} sinken (Minus). Trotzdem ändern?`, [{ value: 'ok', label: 'Trotzdem ändern', kind: 'danger' }, { value: '', label: 'Abbrechen', kind: 'primary' }]);
    if (go !== 'ok') return;
  }
  try { store.mutate((st) => setAvailable(st, m, catId, r.n)); toast(`${c.name}: verfügbar CHF ${money(r.n)}.`, '', { label: 'Rückgängig', fn: () => store.undo() }); } catch (e) { toast(e.message, 'err'); }
}

/** Nach der Eingabe eines Betrags: nur dieser Monat oder für alle kommenden Monate? */
async function chooseScope(catId, cents, inp) {
  const s = store.get(), c = getCategory(s, catId), m = view.month;
  if (cents === (s.budgets[m] && s.budgets[m][catId]) || (!cents && !(s.budgets[m] && s.budgets[m][catId]))) return;
  const auto = !!c.autoAssign;
  const choices = [{ value: 'month', label: 'Nur ' + formatMonth(m), kind: 'primary' }];
  if (cents > 0) choices.push({ value: 'always', label: 'Für alle kommenden Monate' });
  if (auto) choices.push({ value: 'stop', label: 'Nur diesen Monat, Automatik beenden' });
  choices.push({ value: '', label: 'Abbrechen' });
  const scope = await choiceDialog(`${esc(c.name)}: CHF ${money(cents)}`, `Soll der Betrag nur im ${formatMonth(m)} gelten oder auch in allen kommenden Monaten?${auto ? '\nFür diese Kategorie läuft schon eine automatische Zuweisung.' : ''}`, choices);
  if (!scope) { inp.value = inp.defaultValue; return; }
  try { store.mutate((st) => setAssignedScoped(st, m, catId, cents, scope, addMonths(currentMonth(), 1) > m ? addMonths(currentMonth(), 1) : m)); if (scope === 'always') toast('Gilt jetzt für alle kommenden Monate.'); }
  catch (err) { toast(err.message, 'err'); inp.value = inp.defaultValue; }
}

/** Monat per Wischen wechseln: nach links = Folgemonat, nach rechts = Vormonat (Pfeile bleiben). */
export function bindSwipe(root) {
  let x0 = 0, y0 = 0, t0 = 0, ok = false;
  root.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
    ok = e.touches.length === 1 && !!root.querySelector('.pane.budget') && !e.target.closest('input, select, textarea, dialog, #gate');
  }, { passive: true });
  root.addEventListener('touchend', (e) => {
    if (!ok) return; ok = false;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    actions[dx < 0 ? 'next-month' : 'prev-month']();
  }, { passive: true });
}

/** Zugewiesen-Eingabe: speichern beim Verlassen, Pfeiltasten und Enter springen zeilenweise. */
export function bindBudgetInputs(root) {
  const inputs = () => $$('input.amt', root);
  root.addEventListener('focusin', (e) => { if (e.target.matches('input.amt')) e.target.select(); });
  root.addEventListener('keydown', (e) => {
    if (!e.target.matches('input.amt')) return;
    const list = inputs(), i = list.indexOf(e.target);
    let to = -1;
    if (e.key === 'ArrowDown' || e.key === 'Enter') to = i + 1; else if (e.key === 'ArrowUp') to = i - 1; else if (e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur(); return; }
    if (to < 0) return;
    e.preventDefault();
    const next = list[Math.min(Math.max(to, 0), list.length - 1)];
    focusNext.key = next.dataset.fk;
    next.focus();
  });
  root.addEventListener('change', (e) => {
    const inp = e.target;
    if (!inp.matches('input.amt')) return;
    const raw = inp.value.trim();
    const cents = raw === '' ? 0 : parseAmount(raw);
    if (cents == null) { toast('Ungültiger Betrag: «' + raw + '». Beispiel: 250 oder 1\'234.50', 'err'); inp.value = inp.defaultValue; return; }
    chooseScope(inp.dataset.cat, cents, inp);
  });
}

export function openMoveDialog(catId) {
  const s = store.get();
  const m = view.month;
  const v = monthView(s, m);
  const av = v.available[catId] || 0;
  const over = av < 0;
  const amount = over ? -av : av > 0 ? av : 0;
  const optsFor = (sel) => categoryOptions(s, sel, { income: false }).replace(/(<option value="([^"]+)"[^>]*>)([^<]*)<\/option>/g, (all, open, id, label) => `${open}${label} (${money(v.available[id] || 0)})</option>`);
  const html = `<form id="mv" data-autosave novalidate>
    <p class="muted">Verschiebt Zuweisungen im ${formatMonth(m)}. «Zu verteilen» ändert sich dabei nicht.</p>
    <label class="f"><span>Von</span><select name="from"><option value="">Bitte wählen …</option>${optsFor(over ? '' : catId)}</select></label>
    <label class="f"><span>Nach</span><select name="to"><option value="">Bitte wählen …</option>${optsFor(over ? catId : '')}</select></label>
    <label class="f"><span>Betrag (CHF)</span><input name="amount" inputmode="decimal" value="${amount ? esc(amountToInput(amount)) : ''}" placeholder="0.00"></label>
    <p class="err" id="mverr" hidden></p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Verschieben</button></div></form>`;
  return modal('Geld verschieben', html, (d, close) => {
    const f = d.querySelector('#mv');
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const err = (t) => { const p = d.querySelector('#mverr'); p.textContent = t; p.hidden = false; };
      const amt = parseAmount(f.elements.amount.value);
      if (!f.elements.from.value || !f.elements.to.value) return err('Bitte Von und Nach wählen.');
      if (amt == null || amt <= 0) return err('Bitte einen Betrag grösser als 0 eingeben.');
      try { store.mutate((st) => moveMoney(st, m, f.elements.from.value, f.elements.to.value, amt)); } catch (x) { return err(x.message); }
      toast('Geld verschoben.'); close(true);
    });
  });
}
