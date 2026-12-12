// Gemeinsame Bausteine der Oberfläche.
import { esc } from './dom.js';
import { canUndo, canRedo } from './store.js';
import { INCOME, PAYCHECK, ACCOUNT_TYPES, reconcileDue } from './model.js';
import { formatAmount, todayISO, formatDate } from './format.js';
import { reminderNow, lastAny } from './autobackup.js';

export const actions = {};            // data-act -> Funktion(el, event)
export const rerender = { fn: () => {} };   // von app.js gesetzt
export const nav = { go: (hash) => { location.hash = hash; } };
export const focusNext = { key: '' };       // Fokus nach dem Neuzeichnen

export const money = (c, opts) => formatAmount(c, opts);

/** Symbol aus der Symbolleiste in index.html. */
export const icon = (name, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

/**
 * Seitenkopf: grosser Titel und kleine graue Beschreibung. back: Ziel-Aktion (data-act) für den Zurück-Pfeil,
 * actions: fertiges HTML (Knöpfe) rechts. desc darf HTML enthalten (selbst maskieren).
 */
export function pageHead({ title, desc = '', back = '', actions: acts = '' }) {
  return `<header class="phdr">${back ? `<button class="icon back" data-act="${back}" aria-label="Zurück">${icon('back')}</button>` : ''}
    <div class="ptitle"><h1>${esc(title)}</h1>${desc ? `<p class="pdesc">${desc}</p>` : ''}</div>${title === 'Einstellungen' ? '' : '<a class="icon gear" href="#einstellungen" aria-label="Einstellungen" title="Einstellungen">⚙</a>'}${canUndo() ? '<button class="icon undo" data-act="undo" aria-label="Rückgängig" title="Rückgängig (Strg+Z)">↶</button>' : ''}${canRedo() ? '<button class="icon undo" data-act="redo" aria-label="Vorwärts" title="Vorwärts (Strg+Y)">↷</button>' : ''}${acts}</header>`;
}

/**
 * Einheitliche Listenzeile: Symbol im farbigen Quadrat links, fetter Name, kleine graue Beschreibung,
 * Wert oder Badge und Pfeil rechts. title/desc/value sind HTML (selbst maskieren); act: data-act (sonst nur Anzeige).
 */
export function listRow({ icon: ic = 'folder', tone = '', title, desc = '', value = '', valueCls = '', act = '', id = '', attrs = '', chevron = true, cls = '' }) {
  const tag = act ? 'button' : 'div';
  const data = act ? ` data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''}` : '';
  return `<${tag} class="row${tone ? ' tone-' + tone : ''}${act ? '' : ' static'}${cls ? ' ' + cls : ''}"${data}${attrs ? ' ' + attrs : ''}>
    <span class="ico">${icon(ic)}</span><span class="rt"><b>${title}</b>${desc ? `<small>${desc}</small>` : ''}</span>
    <span class="rv ${valueCls}">${value}</span><span class="chev">${chevron && act ? icon('chev') : ''}</span></${tag}>`;
}
export const moneyCls = (c) => (c < 0 ? 'neg' : c > 0 ? 'pos' : 'zero');

/** <option>-Liste der Kategorien nach Gruppen. extra: [{value,label}] vorne. */
export function categoryOptions(s, selected, { income = true, extra = [], showHidden = false, favorites = [] } = {}) {
  let h = extra.map((e) => `<option value="${esc(e.value)}"${e.value === selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('');
  const favs = favorites.map((id) => s.categories.find((c) => c.id === id)).filter((c) => c && !c.hidden);
  if (favs.length) h += '<optgroup label="★ Favoriten">' + favs.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('') + '</optgroup>';
  if (income) h += `<option value="${INCOME}"${selected === INCOME ? ' selected' : ''}>Einnahme (zu verteilen)</option><option value="${PAYCHECK}"${selected === PAYCHECK ? ' selected' : ''}>Lohn (zählt für den Folgemonat)</option>`;
  for (const g of [...s.groups].sort((a, b) => a.sort - b.sort)) {
    const cats = s.categories.filter((c) => c.groupId === g.id && (showHidden || !c.hidden || c.id === selected)).sort((a, b) => a.sort - b.sort);
    if (!cats.length) continue;
    h += `<optgroup label="${esc(g.name)}">` + cats.map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(c.name)}</option>`).join('') + '</optgroup>';
  }
  return h;
}
export function accountOptions(s, selected, { includeClosed = false, except = '' } = {}) {
  return s.accounts.filter((a) => (includeClosed || !a.closed || a.id === selected) && a.id !== except)
    .map((a) => `<option value="${a.id}"${a.id === selected ? ' selected' : ''}>${esc(a.name)}${a.onBudget ? '' : ' (ausserhalb)'}</option>`).join('');
}
export const typeLabel = (t) => ACCOUNT_TYPES[t] || t;

/** Meldung, wenn noch nichts eingerichtet ist. */
export function emptyHint(title, text, btnLabel, act) {
  return `<div class="empty"><h2>${esc(title)}</h2><p>${esc(text)}</p>${btnLabel ? `<button class="btn primary" data-act="${act}">${esc(btnLabel)}</button>` : ''}</div>`;
}

/** Erinnerung «Zeit, die Konten abzugleichen» (Budget- und Konten-Seite). Leer, wenn nichts fällig oder zurückgestellt. */
export function reconcileReminderHtml(s) {
  const today = todayISO();
  if (s.settings.reconcileSnooze && s.settings.reconcileSnooze > today) return '';
  const due = reconcileDue(s, today);
  if (!due.length) return '';
  return `<div class="card fc bad"><b>Zeit, die Konten abzugleichen</b><p class="muted">Seit dem letzten Abgleich ist einige Zeit vergangen. Vergessene Buchungen kannst du mit «Kontostand korrigieren» auf einmal ausgleichen.</p>
    <div class="actions wrap">${due.slice(0, 4).map((d) => `<button class="btn" data-act="reconcile" data-id="${d.account.id}">${esc(d.account.name)} <small class="muted">(seit ${esc(formatDate(d.since))})</small></button>`).join('')}<button class="btn" data-act="reconcile-snooze">In 2 Wochen erinnern</button></div></div>`;
}

/** Erinnerung «Sicherung ist zu alt» (Budget-Seite). Leer, wenn nichts fällig. */
export function backupReminderHtml(s) {
  const age = reminderNow((s.transactions || []).length > 0);
  if (age == null) return '';
  const when = age === Infinity ? 'Du hast auf diesem Gerät noch nie gesichert.' : 'Die letzte Sicherung ist ' + age + ' Tage alt (' + formatDate(lastAny().slice(0, 10)) + ').';
  return `<div class="card fc bad"><b>Zeit für eine Sicherung</b><p class="muted">${when} Eine Sicherung schützt vor Verlust, falls das Gerät kaputtgeht.</p>
    <div class="actions wrap"><button class="btn primary" data-act="bk-drive-save">In Google Drive sichern</button><button class="btn" data-act="bk-file-save">JSON herunterladen</button></div></div>`;
}
