// Gemeinsame Bausteine der Oberfläche.
import { esc } from './dom.js';
import { INCOME, ACCOUNT_TYPES } from './model.js';
import { formatAmount } from './format.js';

export const actions = {};            // data-act -> Funktion(el, event)
export const rerender = { fn: () => {} };   // von app.js gesetzt
export const nav = { go: (hash) => { location.hash = hash; } };
export const focusNext = { key: '' };       // Fokus nach dem Neuzeichnen

export const money = (c, opts) => formatAmount(c, opts);
export const moneyCls = (c) => (c < 0 ? 'neg' : c > 0 ? 'pos' : 'zero');

/** <option>-Liste der Kategorien nach Gruppen. extra: [{value,label}] vorne. */
export function categoryOptions(s, selected, { income = true, extra = [], showHidden = false } = {}) {
  let h = extra.map((e) => `<option value="${esc(e.value)}"${e.value === selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('');
  if (income) h += `<option value="${INCOME}"${selected === INCOME ? ' selected' : ''}>Einnahme (zu verteilen)</option>`;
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
