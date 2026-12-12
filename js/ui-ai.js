// KI-Assistent: Schlüssel-Verwaltung unter Mehr und «Mit KI erfassen» (Foto, Text, Sprache).
import { esc, modal, toast, confirmDialog } from './dom.js';
import { actions, rerender } from './ui-common.js';
import { todayISO, addMonths, formatMonth } from './format.js';
import * as store from './store.js';
import * as ai from './ai.js';
import * as eod from './eodhd.js';
eod.useWorkerProvider(() => (store.get().settings || {}).eodWorker || '');

const OK = 'budget.ai.consent';

export function aiCardHtml() {
  const on = ai.hasKey();
  return `<h2 class="sec">KI-Assistent (Google Gemini)</h2>
    <div class="card"><p>${on ? 'Schlüssel gespeichert (nur auf diesem Gerät). Modell: ' + (ai.getModel() === ai.DEFAULT_MODEL ? 'automatisch (schnellstes zuerst, bei Fehler das nächste)' : esc(ai.getModel())) + '.' : 'Noch kein Schlüssel. Mit deinem eigenen Gemini-Schlüssel kann die App Buchungen aus Foto, Text oder Sprache ausfüllen.'}</p>
      <p class="muted">Der Schlüssel wird nie gesichert, nie abgeglichen und nie exportiert. Auf dem Handy deiner Frau trägst du ihn separat ein. Gesendet wird nur, was du gerade auslesen lässt, plus die Namen deiner Kategorien. Tipp: Setze in Google AI Studio ein Tageslimit für den Schlüssel.</p>
      <div class="actions wrap"><button class="btn primary" data-act="ai-key">${on ? 'Schlüssel ändern' : 'Schlüssel eingeben'}</button>${on ? '<button class="btn" data-act="ai-test">Testen</button><button class="btn danger" data-act="ai-clear">Entfernen</button>' : ''}</div></div>`;
}

export function eodCardHtml() {
  const on = eod.hasKey();
  return `<h2 class="sec">Aktienkurse (EODHD)</h2>
    <div class="card"><p>${on ? 'Schlüssel gespeichert (nur auf diesem Gerät)' + (eod.getWorker() ? ', Abruf über deinen Worker.' : '.') : 'Noch kein Schlüssel. Mit einem eigenen, kostenlosen Schlüssel holt die App Kurse über die ISIN, auch von der SIX.'}</p>
      <p class="muted">Das Tageslimit hängt von deinem Konto ab (Gratis meist 20, bei dir mehr; «Verbindung testen» zeigt es). Eine neue Position kostet 2 Abrufe (Suche und Kurs), danach 1. «Kurse aktualisieren» holt so viele Positionen wie das Limit erlaubt, die ältesten zuerst. Positionen ohne ISIN werden über den Namen gesucht, du bestätigst den Treffer. Gesendet werden nur ISIN und dein Schlüssel, nie Anzahl oder Werte. Ohne Schlüssel (oder ohne ISIN) bleibt die KI-Suche. Den Schlüssel bekommst du nach der Gratis-Registrierung auf eodhd.com. Er wird nie gesichert, abgeglichen oder exportiert.</p>
      <div class="actions wrap"><button class="btn primary" data-act="eod-key">${on ? 'Schlüssel ändern' : 'Schlüssel eingeben'}</button>${on ? '<button class="btn" data-act="eod-test">Verbindung testen</button><button class="btn danger" data-act="eod-clear">Entfernen</button>' : ''}</div></div>`;
}
actions['eod-key'] = async () => {
  const r = await modal('EODHD-Schlüssel', `<form id="eodk" novalidate>
    <label class="f"><span>API-Schlüssel</span><input name="k" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${eod.hasKey() ? '(gespeichert, leer lassen zum Behalten)' : 'Schlüssel von eodhd.com'}" autofocus></label>
    <p class="hint">Kostenlos registrieren auf eodhd.com, dann den «API Key» aus dem Konto kopieren. Er bleibt nur auf diesem Gerät.</p>
    <label class="f"><span>Worker-Adresse (Vermittler, optional)</span><input name="w" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(eod.getWorker())}" placeholder="https://eodhd-proxy.dein-name.workers.dev"></label>
    <p class="hint">Der Browser darf eodhd.com meist nicht direkt abfragen. Dann leitet ein kleiner Cloudflare-Worker die Abfrage weiter (Anleitung im Ordner worker/ des Projekts). Leer lassen = direkt.</p>
    <p class="err" id="eodkerr" hidden></p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Speichern</button></div></form>`,
    (d, close) => d.querySelector('#eodk').addEventListener('submit', (e) => {
      e.preventDefault();
      try { eod.setWorker(e.target.w.value); eod.saveSharedWorker(e.target.w.value, store); } catch (x) { const p = d.querySelector('#eodkerr'); p.textContent = x.message; p.hidden = false; return; }
      close({ k: e.target.k.value.trim() });
    }));
  if (!r) return;
  if (r.k) eod.setKey(r.k);
  toast('Gespeichert.'); rerender.fn();
};
actions['eod-clear'] = async () => {
  if (!await confirmDialog('Den EODHD-Schlüssel von diesem Gerät entfernen?', 'Entfernen', { danger: true })) return;
  eod.setKey(''); toast('Entfernt.'); rerender.fn();
};
actions['eod-test'] = async (el) => {
  el.disabled = true;
  try { const u = await eod.usage(); toast(`EODHD verbunden: heute ${u.used} von ${u.limit} Abrufen benutzt, ${u.remaining} übrig.`); }
  catch (e) { toast(e.message, 'err'); }
  el.disabled = false;
};

actions['ai-key'] = async () => {
  const r = await modal('Gemini-Schlüssel', `<form id="aik" data-autosave novalidate>
    <label class="f"><span>API-Schlüssel</span><input name="k" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ai.hasKey() ? '(gespeichert, leer lassen zum Behalten)' : 'AIza…'}" autofocus></label>
    <label class="f"><span>Modell</span><input name="m" value="${esc(ai.getModel())}" autocapitalize="off" spellcheck="false"></label>
    <p class="hint">Den Schlüssel erstellst du in Google AI Studio. Mit «auto» probiert die App die Gemini-Modelle von schnell nach langsam durch und nimmt das nächste, wenn eines nicht klappt. Ein eigener Modellname wird zuerst versucht.</p>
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

/** Foto verkleinern (max. 1024 px, JPEG), damit Upload und Wartezeit klein bleiben. */
export async function imageToJpeg(file, max = 1024, quality = 0.75) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', quality);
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
    <div class="aibar" id="ai-bar" hidden role="status"><span></span><i></i></div>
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
      go.disabled = true; err.hidden = true;
      const t0 = performance.now(), bar = d.querySelector('#ai-bar');
      bar.hidden = false;
      const tick = () => { const sec = Math.floor((performance.now() - t0) / 1000); bar.querySelector('span').textContent = (image ? 'Foto wird gesendet und gelesen' : 'Wird gelesen') + ' … ' + sec + ' s'; go.textContent = 'Liest … ' + sec + ' s'; };
      tick(); const timer = setInterval(tick, 500);
      try {
        const r = await ai.parseTransaction(store.get(), { text, image: image && { mime: image.mime, data: image.data }, today: todayISO() });
        toast('Erkannt in ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s.');
        close(r);
      }
      catch (ex) { err.textContent = ex.message; err.hidden = false; go.disabled = false; go.textContent = 'Auslesen'; bar.hidden = true; }
      finally { clearInterval(timer); }
    });
  });
}

// ---------------------------------------------------------------- Teil 2: Fragen, Rückblick, Suche
const OK2 = 'budget.ai.consent2';
async function consentSummary() {
  if (!ai.hasKey()) { toast('Zuerst unter Einstellungen den KI-Schlüssel eingeben.', 'err'); return false; }
  if (localStorage.getItem(OK2)) return true;
  if (!await confirmDialog('Für Fragen und Rückblick sendet die App eine Zusammenfassung an Google (Gemini): Monatssummen pro Kategorie der letzten Monate und Kontostände. Keine einzelnen Buchungen, keine Empfänger. Du siehst vor dem Senden, was mitgeht.', 'Verstanden', { title: 'Was an Google geht' })) return false;
  localStorage.setItem(OK2, '1'); return true;
}
/** Sehr einfache Darstellung: Absätze, «- »-Listen und **fett**, alles maskiert. */
function richText(t) {
  const inl = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const out = []; let list = [];
  const flush = () => { if (list.length) { out.push('<ul>' + list.map((l) => '<li>' + inl(l) + '</li>').join('') + '</ul>'); list = []; } };
  for (const line of String(t).split('\n')) {
    const m = line.match(/^\s*[-*•]\s+(.*)$/);
    if (m) list.push(m[1]); else { flush(); if (line.trim()) out.push('<p>' + inl(line.trim()) + '</p>'); }
  }
  flush(); return out.join('');
}
const sentPreview = () => `<details class="muted"><summary>Was wird gesendet?</summary><pre class="sent">${esc(JSON.stringify(ai.budgetSummary(store.get(), todayISO()), null, 1)).slice(0, 6000)}</pre></details>`;

actions['ai-ask'] = async () => {
  if (!await consentSummary()) return;
  const history = [];
  await modal('Frag dein Budget', `<div id="aichat" class="aichat"><p class="muted">Zum Beispiel: «Wieso war ich im November überzogen?» oder «Was gebe ich pro Monat fürs Auto aus?»</p></div>
    <form id="aiq" novalidate><label class="f"><span>Deine Frage</span><textarea name="q" rows="2" autofocus></textarea></label>
    <p class="err" id="aiqerr" role="alert" hidden></p>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit" id="aiqgo">Fragen</button></div></form>${sentPreview()}`, (d) => {
    const f = d.querySelector('#aiq'), box = d.querySelector('#aichat'), err = d.querySelector('#aiqerr'), go = d.querySelector('#aiqgo');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = f.q.value.trim(); if (!q) return;
      err.hidden = true; go.disabled = true; go.textContent = 'Denkt nach …';
      box.insertAdjacentHTML('beforeend', `<p class="aiq"><b>${esc(q)}</b></p>`); f.q.value = '';
      try { const a = await ai.ask(store.get(), q, { history, today: todayISO() }); history.push({ role: 'user', text: q }, { role: 'ai', text: a }); box.insertAdjacentHTML('beforeend', '<div class="aia">' + richText(a) + '</div>'); box.scrollTop = box.scrollHeight; }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
      go.disabled = false; go.textContent = 'Fragen';
    });
  }, { wide: true });
};

actions['ai-review'] = async () => {
  if (!await consentSummary()) return;
  const now = todayISO(), cur = now.slice(0, 7);
  const months = [0, 1, 2, 3, 4, 5].map((i) => addMonths(cur, -i));
  await modal('Monatsrückblick', `<form id="air" novalidate><label class="f"><span>Monat</span><select name="m">${months.map((m, i) => `<option value="${m}"${(i === 1 && Number(now.slice(8)) <= 10) || (i === 0 && Number(now.slice(8)) > 10) ? ' selected' : ''}>${esc(formatMonth(m))}</option>`).join('')}</select></label>
    <div class="actions"><span class="grow"></span><button class="btn primary" type="submit" id="airgo">Rückblick erstellen</button></div></form>
    <p class="err" id="airerr" role="alert" hidden></p><div id="airout" class="aia"></div>${sentPreview()}`, (d) => {
    const f = d.querySelector('#air'), out = d.querySelector('#airout'), err = d.querySelector('#airerr'), go = d.querySelector('#airgo');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true; go.disabled = true; go.textContent = 'Schreibt …'; out.innerHTML = '';
      try { out.innerHTML = richText(await ai.review(store.get(), f.m.value, todayISO())); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
      go.disabled = false; go.textContent = 'Neu erstellen';
    });
  }, { wide: true });
};

actions['ai-search'] = async () => {
  if (!ai.hasKey()) return toast('Zuerst unter Einstellungen den KI-Schlüssel eingeben.', 'err');
  if (!localStorage.getItem(OK)) {
    if (!await confirmDialog('Dein Suchtext und die Namen deiner Kategorien und Konten werden an Google (Gemini) gesendet. Buchungen gehen nicht mit.', 'Verstanden', { title: 'Was an Google geht' })) return;
    localStorage.setItem(OK, '1');
  }
  const r = await modal('Mit KI suchen', `<form id="ais" novalidate><label class="f"><span>Was suchst du?</span><input name="q" placeholder="z. B. alles fürs Auto im Oktober" autofocus></label>
    <p class="err" id="aiserr" role="alert" hidden></p><div class="actions"><span class="grow"></span><button class="btn primary" type="submit" id="aisgo">Suchen</button></div></form>`, (d, close) => {
    const f = d.querySelector('#ais'), err = d.querySelector('#aiserr'), go = d.querySelector('#aisgo');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const q = f.q.value.trim(); if (!q) return;
      err.hidden = true; go.disabled = true; go.textContent = 'Sucht …';
      try { close(await ai.parseFilter(store.get(), q, todayISO())); } catch (ex) { err.textContent = ex.message; err.hidden = false; go.disabled = false; go.textContent = 'Suchen'; }
    });
  });
  if (!r) return;
  const { filter } = await import('./ui-tx.js');
  Object.assign(filter, { q: '', month: '', categoryId: '', accountId: '', type: '', limit: 100 }, r);
  const { nav } = await import('./ui-common.js');
  if (location.hash === '#buchungen') rerender.fn(); else nav.go('#buchungen');
};
