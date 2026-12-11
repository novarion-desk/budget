// Sparziele in der Oberfläche: Fortschrittsbalken in der Monatsansicht, Zusammenfassung, Ziel bearbeiten, «Alle Ziele füllen».
import { esc, modal, toast } from './dom.js';
import * as store from './store.js';
import { setGoal, getCategory, GOAL_TYPES } from './model.js';
import { goalStatus, fundGoals } from './goals.js';
import { parseAmount, amountToInput, formatDate, formatMonth } from './format.js';
import { actions, money, rerender } from './ui-common.js';

/** Kurztext zum Ziel: «CHF 1'500.00 pro Monat». */
export function goalText(g) {
  if (g.type === 'monthly') return `CHF ${money(g.amount)} pro Monat`;
  if (g.type === 'byDate') return `CHF ${money(g.amount)} bis ${formatDate(g.dueDate)}`;
  return `Mindestens CHF ${money(g.amount)} halten`;
}

/** Zeile mit Fortschrittsbalken unter der Kategorie (leer, wenn kein Ziel). */
export function goalRowHtml(st) {
  if (!st) return '';
  const g = st.goal;
  let status;
  if (st.covered) status = '<b class="gok">✓ gedeckt</b>';
  else status = `<b class="gwarn">Es fehlen CHF ${money(st.missing)}</b>`;
  const hint = g.type === 'byDate' && st.need > 0 ? ` · nötig diesen Monat: CHF ${money(st.need)}` : '';
  return `<button class="goalbar ${st.covered ? 'ok' : 'open'}" data-act="edit-goal" data-id="${st.category ? st.category.id : ''}" aria-label="Ziel bearbeiten: ${esc(goalText(g))}">
    <span class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(st.progress * 100)}"><i style="width:${Math.round(st.progress * 100)}%"></i></span>
    <span class="gtxt">${esc(goalText(g))}${esc(hint)} · ${status}</span></button>`;
}

/** Zusammenfassung über der Tabelle: wie viele Ziele gedeckt sind, mit Knopf «Alle Ziele füllen». */
export function goalSummaryHtml(sum, month) {
  if (!sum.total) return '';
  if (!sum.open) return `<div class="gsum ok" role="status"><span>🎯 Alle ${sum.total} Ziele für ${formatMonth(month)} sind gedeckt.</span></div>`;
  return `<div class="gsum warn" role="status"><span>🎯 ${sum.total - sum.open} von ${sum.total} Zielen gedeckt. Es fehlen CHF ${money(sum.missing)}.</span>
    <button class="btn small" data-act="fund-goals">Alle Ziele füllen</button></div>`;
}

export function openGoalDialog(catId, month) {
  const s = store.get();
  const c = getCategory(s, catId);
  if (!c) return;
  const g = c.goal || { type: 'monthly', amount: 0, dueDate: '' };
  const html = `<form id="gf" data-autosave novalidate>
    <label class="f"><span>Art des Ziels</span><select name="type">${Object.entries(GOAL_TYPES).map(([k, v]) => `<option value="${k}"${g.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <p class="muted" id="gdesc"></p>
    <label class="f"><span id="gamt">Betrag (CHF)</span><input name="amount" inputmode="decimal" placeholder="0.00" value="${g.amount ? esc(amountToInput(g.amount)) : ''}" autofocus></label>
    <label class="f" id="gdue"><span>Bis wann</span><input type="date" name="due" value="${esc(g.dueDate || '')}"></label>
    <p class="err" id="gerr" hidden></p>
    <div class="actions">${c.goal ? '<button type="button" class="btn danger" id="gdel">Ziel entfernen</button>' : ''}<span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`;
  return modal('Sparziel: ' + c.name, html, (d, close) => {
    const f = d.querySelector('#gf');
    const desc = { monthly: 'Jeden Monat soll dieser Betrag zugewiesen werden (z. B. Miete, Abos).',
      byDate: 'Bis zum Datum soll dieser Betrag zusammenkommen. Die App rechnet aus, wie viel du pro Monat zuweisen musst (z. B. Ferien, Steuern).',
      minimum: 'Verfügbar soll nie unter diesen Betrag fallen (z. B. Notgroschen). Die App zeigt, was zum Auffüllen fehlt.' };
    const sync = () => {
      const t = f.elements.type.value;
      d.querySelector('#gdesc').textContent = desc[t];
      d.querySelector('#gdue').hidden = t !== 'byDate';
      d.querySelector('#gamt').textContent = t === 'monthly' ? 'Betrag pro Monat (CHF)' : t === 'byDate' ? 'Gesamtbetrag (CHF)' : 'Mindestbestand (CHF)';
    };
    f.elements.type.addEventListener('change', sync); sync();
    const err = (t) => { const p = d.querySelector('#gerr'); p.textContent = t; p.hidden = false; };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = parseAmount(f.elements.amount.value);
      if (amount == null || amount <= 0) return err('Bitte einen Betrag grösser als 0 eingeben.');
      const type = f.elements.type.value, dueDate = f.elements.due.value;
      if (type === 'byDate' && !dueDate) return err('Bitte ein Datum wählen.');
      try { store.mutate((st) => setGoal(st, catId, { type, amount, dueDate })); } catch (x) { return err(x.message); }
      toast('Ziel gespeichert.'); close(true);
    });
    const del = d.querySelector('#gdel');
    if (del) del.addEventListener('click', () => { store.mutate((st) => setGoal(st, catId, null)); toast('Ziel entfernt.'); close(true); });
  });
}

export function goalLabel(c) { return c.goal ? goalText(c.goal) : ''; }

// month wird von ui-budget gesetzt (aktuell angezeigter Monat)
export const ctx = { month: '' };
actions['edit-goal'] = (el) => openGoalDialog(el.dataset.id, ctx.month);
actions['fund-goals'] = () => {
  let r;
  try { store.mutate((s) => { r = fundGoals(s, ctx.month); }); } catch (e) { return toast(e.message, 'err'); }
  if (!r.given) return toast(r.unfunded ? 'Es ist nichts mehr zu verteilen.' : 'Alle Ziele sind schon gedeckt.');
  const rest = r.partial ? ` ${r.partial} Ziel nur teilweise (Zu verteilen reicht nicht).` : '';
  toast(`CHF ${money(r.given)} auf ${r.full + r.partial} Kategorien verteilt.${rest}`);
};
export { goalStatus };
