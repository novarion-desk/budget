// KI-Assistent: Schlüssel-Verwaltung unter Mehr und «Mit KI erfassen» (Foto, Text, Sprache).
import { esc, modal, toast, confirmDialog } from './dom.js';
import { actions, rerender } from './ui-common.js';
import { todayISO } from './format.js';
import * as store from './store.js';
import * as ai from './ai.js';

const OK = 'budget.ai.consent';

export function aiCardHtml() {
  const on = ai.hasKey();
  return `<h2 class="sec">KI-Assistent (Google Gemini)</h2>
    <div class="card"><p>${on ? 'Schlüssel gespeichert (nur auf diesem Gerät). Modell: ' + esc(ai.getModel()) + '.' : 'Noch kein Schlüssel. Mit deinem eigenen Gemini-Schlüssel kann die App Buchungen aus Foto, Text oder Sprache ausfüllen.'}</p>
      <p class="muted">Der Schlüssel wird nie gesichert, nie abgeglichen und nie exportiert. Auf dem Handy deiner Frau trägst du ihn separat ein. Gesendet wird nur, was du gerade auslesen lässt, plus die Namen deiner Kategorien. Tipp: Setze in Google AI Studio ein Tageslimit für den Schlüssel.</p>
      <div class="actions wrap"><button class="btn primary" data-act="ai-key">${on ? 'Schlüssel ändern' : 'Schlüssel eingeben'}</button>${on ? '<button class="btn" data-act="ai-test">Testen</button><button class="btn danger" data-act="ai-clear">Entfernen</button>' : ''}</div></div>`;
}

actions['ai-key'] = async () => {
  const r = await modal('Gemini-Schlüssel', `<form id="aik" data-autosave novalidate>
    <label class="f"><span>API-Schlüssel</span><input name="k" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ai.hasKey() ? '(gespeichert, leer lassen zum Behalten)' : 'AIza…'}" autofocus></label>
    <label class="f"><span>Modell</span><input name="m" value="${esc(ai.getModel())}" autocapitalize="off" spellcheck="false"></label>
    <p class="hint">Den Schlüssel erstellst du in Google AI Studio. Standardmodell ist «${esc(ai.DEFAULT_MODEL)}».</p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`,
    (d, close) => d.querySelector('#aik').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; close({ k: f.k.value.trim(), m: f.m.value.trim() }); }));
  if (!r) return;
  ai.setKey(r.k || ai.getKey(), r.m);
  toast('Gespeichert.'); rerender.fn();
};
actions['ai-clear'] = async () => {
  if (!await confirmDialog('Den KI-Schlüssel von diesem Gerät entfernen?', 'Entfernen', { danger: true })) return;
  ai.setKey('', ''); toast('Entfernt.'); rerender.fn();
};
actions['ai-test'] = async (el) => {
  el.disabled = true;
  try { const t = await ai.generate([{ text: 'Antworte nur mit dem Wort: bereit' }]); toast('KI antwortet: ' + t.trim().slice(0, 40)); }
  catch (e) { toast(e.message, 'err'); }
  el.disabled = false;
};

/** Foto verkleinern (max. 1600 px, JPEG), damit Upload und Kosten klein bleiben. */
async function imageToJpeg(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { mime: 'image/jpeg', data: url.split(',')[1], url };
}

/** Dialog «Mit KI erfassen». Gibt das gemappte Ergebnis ({type, amount, payee, date, categoryId, memo}) oder undefined zurück. */
export async function openAiCapture() {
  if (!ai.hasKey()) { toast('Zuerst unter Mehr → KI-Assistent den Schlüssel eingeben.', 'err'); return; }
  if (!localStorage.getItem(OK)) {
    if (!await confirmDialog('Dein Text oder Foto und die Namen deiner Kategorien werden an Google (Gemini) gesendet, nur wenn du auf «Auslesen» tippst. Einzelne Buchungen oder Kontostände gehen nicht mit.', 'Verstanden', { title: 'Was an Google geht' })) return;
    localStorage.setItem(OK, '1');
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const html = `<form id="aif" novalidate>
    <label class="f"><span>Text oder Sprache</span><textarea name="t" rows="3" placeholder="z. B. gestern 23.40 Migros" autofocus></textarea></label>
    <div class="actions wrap"><button type="button" class="btn" id="ai-photo">📷 Foto / Kassenzettel</button>${SR ? '<button type="button" class="btn" id="ai-mic">🎤 Sprechen</button>' : ''}</div>
    <input type="file" id="ai-file" accept="image/*" capture="environment" hidden>
    <img id="ai-prev" alt="Vorschau" hidden style="max-width:100%;max-height:200px;border-radius:12px;margin:8px 0">
    <p class="err" id="ai-err" role="alert" hidden></p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit" id="ai-go">Auslesen</button></div></form>`;
  return modal('Mit KI erfassen', html, (d, close) => {
    const f = d.querySelector('#aif'), err = d.querySelector('#ai-err'), go = d.querySelector('#ai-go');
    let image = null, rec = null;
    d.querySelector('#ai-photo').addEventListener('click', () => d.querySelector('#ai-file').click());
    d.querySelector('#ai-file').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try { image = await imageToJpeg(file); const p = d.querySelector('#ai-prev'); p.src = image.url; p.hidden = false; err.hidden = true; }
      catch { err.textContent = 'Das Foto konnte nicht gelesen werden.'; err.hidden = false; }
    });
    const mic = d.querySelector('#ai-mic');
    if (mic) mic.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = 'de-CH'; rec.interimResults = false;
      rec.onresult = (ev) => { f.t.value = (f.t.value + ' ' + ev.results[0][0].transcript).trim(); };
      rec.onend = () => { rec = null; mic.textContent = '🎤 Sprechen'; };
      rec.onerror = () => { rec = null; mic.textContent = '🎤 Sprechen'; };
      mic.textContent = '⏹ Stopp'; rec.start();
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = f.t.value.trim();
      if (!text && !image) { err.textContent = 'Bitte Text eingeben oder ein Foto machen.'; err.hidden = false; return; }
      go.disabled = true; go.textContent = 'Liest …'; err.hidden = true;
      try { close(await ai.parseTransaction(store.get(), { text, image: image && { mime: image.mime, data: image.data }, today: todayISO() })); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; go.disabled = false; go.textContent = 'Auslesen'; }
    });
  });
}
