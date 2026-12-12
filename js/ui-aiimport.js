// KI-Import: Prompt kopieren, Antwort der KI einfügen, prüfen, einzeln anpassen, übernehmen.
import { esc, modal, toast } from './dom.js';
import * as store from './store.js';
import { actions, categoryOptions, accountOptions, rerender, money } from './ui-common.js';
import { todayISO, currentMonth, amountToInput, parseAmount } from './format.js';
import { ACCOUNT_TYPES } from './model.js';
import { startPrompt, parseStartImport, applyStartImport, defaultMode, txPrompt, parseTxImport, applyTxImport } from './aiimport.js';

export function aiImportCardHtml() {
  return `<h2 class="sec">Mit KI importieren</h2>
    <div class="card"><p class="muted">Ohne Schlüssel: Die App gibt dir einen Prompt zum Kopieren. Du gibst ihn mit deinen Zahlen in eine KI deiner Wahl (ChatGPT, Claude, Gemini …) und fügst die Antwort hier ein. Du siehst alles zuerst als Liste, kannst einzeln anpassen, und es wird nichts gespeichert, bevor du «Übernehmen» tippst.</p>
      <div class="actions wrap"><button class="btn" data-act="aiimp-start">Start-Budget importieren</button><button class="btn" data-act="aiimp-tx">Buchungen importieren</button></div></div>`;
}

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Kopiert ✓'; }
  catch { const ta = btn.closest('.mbody').querySelector('textarea[readonly]'); const det = ta.closest('details'); det.open = true; ta.focus(); ta.select(); btn.textContent = 'Bitte von Hand kopieren'; }
}

/** Schritt 2: Prüfliste mit Haken und Einzelbearbeitung, «Zurück» und «Übernehmen». */
export function mountReview({ s1, s2, close, prep, listHtml, collect, apply, doneText }) {
  s2.innerHTML = listHtml(prep, store.get()) + `<p class="err" id="aerr" role="alert" hidden></p>
    <div class="actions"><button type="button" class="btn" id="back">Zurück</button><span class="grow"></span><button type="button" class="btn primary" id="go">Übernehmen</button></div>`;
  s1.hidden = true; s2.hidden = false;
  const count = () => { const n = s2.querySelectorAll('input.pick:checked').length + [...s2.querySelectorAll('select.mode')].filter((x) => x.value !== 'skip').length; s2.querySelector('#go').textContent = `Übernehmen (${n})`; s2.querySelector('#go').disabled = !n; };
  s2.addEventListener('change', count); count();
  s2.querySelector('#back').addEventListener('click', () => { s2.hidden = true; s1.hidden = false; });
  s2.querySelector('#go').addEventListener('click', () => {
    const picked = collect(prep, s2);
    const aerr = s2.querySelector('#aerr'); aerr.hidden = true;
    try {
      let msg = '';
      store.mutate((st) => { msg = apply(st, prep, picked); });
      toast(msg || doneText, '', { label: 'Rückgängig', fn: () => store.undo() });
      close(true); rerender.fn();
    } catch (ex) { aerr.textContent = ex.message; aerr.hidden = false; }
  });
}

/** Gemeinsamer Rahmen: Schritt 1 (Prompt + Einfügefeld), Schritt 2 (Liste). */
function openImport({ title, intro, prompt, parse, listHtml, collect, apply, doneText }) {
  const html = `<div id="step1"><p class="muted">${intro}</p>
    <div class="actions wrap"><button type="button" class="btn primary" id="cp">1. Prompt kopieren</button></div>
    <details><summary class="muted">Prompt anzeigen</summary><textarea readonly rows="8" class="mono">${esc(prompt)}</textarea></details>
    <label class="f"><span>2. Antwort der KI hier einfügen</span><textarea name="resp" rows="6" placeholder="{ … }"></textarea></label>
    <p class="err" id="ierr" role="alert" hidden></p>
    <div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="chk">3. Prüfen</button></div></div>
    <div id="step2" hidden></div>`;
  return modal(title, html, (d, close) => {
    const s1 = d.querySelector('#step1'), s2 = d.querySelector('#step2'), err = d.querySelector('#ierr');
    d.querySelector('#cp').addEventListener('click', (e) => copy(prompt, e.currentTarget));
    d.querySelector('#chk').addEventListener('click', () => {
      err.hidden = true;
      let prep;
      try { prep = parse(d.querySelector('[name=resp]').value, store.get()); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; return; }
      mountReview({ s1, s2, close, prep, listHtml, collect, apply, doneText });
    });
  }, { wide: true });
}

const warn = (w) => (w && w.length ? `<div class="card"><ul class="warnl">${w.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
const cents = (v) => { const c = parseAmount(String(v || '').replace(/CHF/i, '')); return c == null ? 0 : c; };

/** Prüfliste für Buchungen (KI-Import und Bank-Import). */
export const txReviewHtml = (p, s) => `${warn(p.warnings)}<div class="tblwrap"><table class="tbl pm aitbl"><thead><tr><th></th><th>Datum</th><th>Empfänger</th><th class="num">Betrag</th><th>Kategorie</th><th>Konto</th></tr></thead><tbody>${p.items.map((t) => `<tr data-key="${t.key}" class="${t.error ? 'bad' : ''}"><td><input type="checkbox" class="pick" ${t.error || t.duplicate ? '' : 'checked'} aria-label="Übernehmen"></td>
      <td><input type="date" name="date" value="${esc(t.date)}"></td>
      <td><input name="payee" value="${esc(t.payee)}">${t.duplicate ? '<br><small class="muted">gibt es schon (gleiches Datum, Betrag, Empfänger)</small>' : ''}${t.error ? `<br><small class="bad">${esc(t.error)}</small>` : ''}${t.categoryGuess && !t.categoryId ? `<br><small class="muted">Kategorie «${esc(t.categoryGuess)}» gibt es nicht</small>` : ''}</td>
      <td class="num"><input name="amount" inputmode="decimal" value="${t.amount ? esc(amountToInput(t.amount)) : ''}"></td>
      <td><select name="cat"><option value="">(keine)</option>${categoryOptions(s, t.categoryId, { income: true })}</select></td>
      <td><select name="acc">${accountOptions(s, t.accountId)}</select></td></tr>`).join('')}</tbody></table></div>
      <p class="muted">Ausgaben negativ, Einnahmen positiv. Doppelte sind nicht angehakt.</p>`;
export const txReviewCollect = (p, root) => {
      const keys = [];
      root.querySelectorAll('tr[data-key]').forEach((tr) => {
        const it = p.items.find((x) => x.key === tr.dataset.key);
        it.date = tr.querySelector('[name=date]').value; it.payee = tr.querySelector('[name=payee]').value.trim();
        const amt = parseAmount(tr.querySelector('[name=amount]').value); it.amount = amt == null ? 0 : amt;
        it.categoryId = tr.querySelector('[name=cat]').value; it.accountId = tr.querySelector('[name=acc]').value;
        it.error = !it.date ? 'Datum fehlt.' : !it.amount ? 'Betrag fehlt.' : '';
        if (tr.querySelector('input.pick').checked) keys.push(it.key);
      });
      return keys;
    };

actions['aiimp-start'] = () => openImport({
  title: 'Start-Budget mit KI importieren',
  intro: 'Schreibe deine Konten, Kategorien und Beträge frei hin, hänge sie hinten an den Prompt an und gib alles der KI. Sie macht daraus Konten, Gruppen und Kategorien.',
  prompt: startPrompt(),
  parse: (t, s) => parseStartImport(t, s, { today: todayISO(), month: currentMonth() }),
  listHtml: (p, s) => {
    const modeSel = (row, isAcc) => { const m = defaultMode(row, isAcc), up = row.exists; return `<select name="mode" class="mode" aria-label="Was tun"><option value="${up ? 'update' : 'new'}"${m !== 'skip' ? ' selected' : ''}>${up ? 'Aktualisieren' : 'Neu anlegen'}</option><option value="skip"${m === 'skip' ? ' selected' : ''}>Nichts tun</option></select>`; };
    const onlyApp = (list, what) => '';
    return `${warn(p.warnings)}
    <p class="muted">Pro Zeile entscheidest du: <b>Neu anlegen</b> (gibt es noch nicht), <b>Aktualisieren</b> (gibt es schon, der Wert aus deinem Text ersetzt den heutigen) oder <b>Nichts tun</b>. Gelöscht wird nie etwas. Was in der App steht und nicht in deinem Text, bleibt wie es ist.</p>
    ${p.accounts.length ? `<h3>Konten</h3><table class="tbl pm aitbl"><thead><tr><th>Name und Aktion</th><th>Art</th><th>Im Budget</th><th class="num">Saldo</th></tr></thead><tbody>${p.accounts.map((a) => `<tr data-key="${a.key}">
      <td><input name="name" value="${esc(a.name)}"><br>${modeSel(a, true)}${a.exists ? `<br><small class="muted">gibt es schon. Heute CHF ${money(a.current)}${a.hasBalance ? ', neu CHF ' + money(a.balance) + (a.balance !== a.current ? ' (Aktualisieren bucht die Differenz als «Korrektur Kontostand»)' : ' (gleich)') : ', im Text steht kein Saldo'}</small>` : ''}</td>
      <td><select name="type">${Object.entries(ACCOUNT_TYPES).map(([k, v]) => `<option value="${k}"${a.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><input type="checkbox" name="on" ${a.onBudget ? 'checked' : ''}></td><td class="num"><input name="bal" inputmode="decimal" value="${esc(amountToInput(a.balance))}"></td></tr>`).join('')}</tbody></table>` : ''}
    ${p.categories.length ? `<h3>Gruppen und Kategorien</h3><table class="tbl pm aitbl"><thead><tr><th>Kategorie und Aktion</th><th>Gruppe</th><th class="num">Pro Monat</th></tr></thead><tbody>${p.categories.map((c) => `<tr data-key="${c.key}">
      <td><input name="cname" value="${esc(c.name)}"><br>${modeSel(c, false)}${c.exists && c.name ? `<br><small class="muted">gibt es schon. Heute CHF ${money(c.current)} pro Monat${c.hasMonthly ? ', neu CHF ' + money(c.monthly) : ', im Text steht kein Betrag'}</small>` : ''}</td>
      <td><input name="group" value="${esc(c.group)}"></td><td class="num"><input name="monthly" inputmode="decimal" value="${esc(amountToInput(c.monthly))}"></td></tr>`).join('')}</tbody></table>` : ''}
    <p class="muted">Neue Konten bekommen den Saldo als Startsaldo mit heutigem Datum. «Pro Monat» ist die Zuteilung für den laufenden Monat.</p>`;
  },
  collect: (p, root) => {
    const keys = []; p._modes = {};
    root.querySelectorAll('tr[data-key]').forEach((tr) => {
      const key = tr.dataset.key, a = p.accounts.find((x) => x.key === key), c = p.categories.find((x) => x.key === key);
      if (a) { a.name = tr.querySelector('[name=name]').value.trim(); a.type = tr.querySelector('[name=type]').value; a.onBudget = tr.querySelector('[name=on]').checked; a.balance = cents(tr.querySelector('[name=bal]').value); }
      if (c) { c.group = tr.querySelector('[name=group]').value.trim(); c.name = tr.querySelector('[name=cname]').value.trim(); c.monthly = Math.max(0, cents(tr.querySelector('[name=monthly]').value)); }
      const mode = tr.querySelector('select.mode').value;
      p._modes[key] = mode; if (mode !== 'skip') keys.push(key);
    });
    return keys;
  },
  apply: (st, p, keys) => { const m = applyStartImport(st, p, p._modes, { today: todayISO(), month: currentMonth() }); return `Übernommen: ${m.accounts} neue Konten, ${m.corrected} Kontostände korrigiert, ${m.groups} neue Gruppen, ${m.categories} neue Kategorien, ${m.assigned} Zuteilungen.`; },
  doneText: 'Übernommen.'
});

actions['aiimp-tx'] = () => {
  const s0 = store.get();
  if (!s0.accounts.some((a) => !a.closed)) { toast('Lege zuerst ein Konto an (oder importiere das Start-Budget).', 'err'); return; }
  return openImport({
    title: 'Buchungen mit KI importieren',
    intro: 'Hänge deine Zeilen (Kontoauszug, Liste, Notizen) hinten an den Prompt an. Der Prompt enthält deine Kategorien und Konten, damit die KI passende Namen wählt.',
    prompt: txPrompt(s0),
    parse: (t, s) => parseTxImport(t, s, { today: todayISO() }),
    listHtml: txReviewHtml,
    collect: txReviewCollect,
    apply: (st, p, keys) => `${applyTxImport(st, p.items, keys)} Buchungen übernommen.`,
    doneText: 'Übernommen.'
  });
};
