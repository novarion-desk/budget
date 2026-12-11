// Kleine Hilfsfunktionen für Oberfläche: Dialoge, Hinweise, Bestätigung.
import { escapeHtml as esc } from './format.js';
export { esc };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer = 0;
export function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg; el.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'err' ? 6000 : 3000);
}

/**
 * Dialog öffnen. html: Inhalt. onMount(dialogEl, close) für Ereignisse. Gibt ein Promise zurück, das mit dem
 * Wert aus close(value) aufgelöst wird (undefined beim Abbrechen).
 */
export function modal(title, html, onMount, { wide = false, full = false } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal' + (wide ? ' wide' : '') + (full ? ' full' : '');
    d.innerHTML = `<form method="dialog" class="mhead"><h2>${esc(title)}</h2><button class="icon" value="cancel" aria-label="Schliessen">✕</button></form><div class="mbody">${html}</div>`;
    document.body.appendChild(d);
    let result;
    const close = (v) => { result = v; d.close(); };
    d.addEventListener('close', () => { d.remove(); resolve(result); });
    d.addEventListener('cancel', () => { result = undefined; });
    d.showModal();
    if (onMount) onMount(d, close);
    const first = d.querySelector('[autofocus]') || d.querySelector('input:not([type=hidden]), select');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus();
  });
}

/** Ja/Nein-Frage. */
export function confirmDialog(text, okLabel = 'OK', { danger = false, title = 'Bestätigen', cancelLabel = 'Abbrechen' } = {}) {
  return modal(title, `<p>${esc(text).replace(/\n/g, '<br>')}</p><div class="actions"><button class="btn" data-v="0">${esc(cancelLabel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(okLabel)}</button></div>`,
    (d, close) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) close(b.dataset.v === '1'); })).then((v) => !!v);
}

/** Auswahl zwischen mehreren Knöpfen: choices = [{value,label,kind}] -> value oder undefined. */
export function choiceDialog(title, text, choices) {
  const btns = choices.map((c) => `<button class="btn ${c.kind || ''}" data-v="${esc(c.value)}">${esc(c.label)}</button>`).join('');
  return modal(title, `<p>${esc(text).replace(/\n/g, '<br>')}</p><div class="actions col">${btns}</div>`,
    (d, close) => d.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) close(b.dataset.v); }));
}

/** Datei als Download speichern. */
export function download(name, text, mime = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/** Datei wählen und als Text lesen. */
export function pickTextFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = () => { const f = i.files[0]; if (!f) return resolve(null); const r = new FileReader(); r.onload = () => resolve({ name: f.name, text: String(r.result) }); r.readAsText(f); };
    i.click();
  });
}

/** Eine oder mehrere Dateien wählen und als Bytes lesen: [{name, buffer}] (leer beim Abbrechen). */
export function pickFiles({ accept = '.csv,.tsv,.txt,text/csv', multiple = true } = {}) {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = async () => {
      const out = [];
      for (const f of i.files) out.push({ name: f.name, buffer: await f.arrayBuffer() });
      resolve(out);
    };
    i.oncancel = () => resolve([]);
    i.click();
  });
}

/** Texteingabe-Dialog. Gibt den Text zurück oder undefined beim Abbrechen. */
export function promptDialog(title, label, value = '', okLabel = 'OK') {
  return modal(title, `<form novalidate><label class="f"><span>${esc(label)}</span><input name="v" value="${esc(value)}" autofocus></label><div class="actions"><span class="grow"></span><button class="btn primary" type="submit">${esc(okLabel)}</button></div></form>`,
    (d, close) => d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); close(e.target.elements.v.value); }));
}
