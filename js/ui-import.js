// Einmaliger YNAB-Import: Dateien wählen -> Konten zuordnen -> Kontrolle -> Importieren. Nichts passiert still:
// erst die Vorschau mit Kontrolle gegen YNAB, dann Bestätigung; der bisherige Stand bleibt als «vorheriger Stand» erhalten.
import { esc, modal, toast, confirmDialog, pickFiles, download } from './dom.js';
import * as store from './store.js';
import { ACCOUNT_TYPES } from './model.js';
import { readExportFile, prepareImport, accountConfig, buildImport } from './ynab.js';
import { formatDate, formatMonth, todayISO } from './format.js';
import { money, nav } from './ui-common.js';

const FORMATS = { auto: 'automatisch erkennen', dmy: 'TT/MM/JJJJ (z. B. 31.12.2026)', mdy: 'MM/TT/JJJJ (z. B. 12/31/2026)', ymd: 'JJJJ-MM-TT (z. B. 2026-12-31)' };

function counts(c) {
  const inner = [c.transfers ? `${c.transfers} Überweisungen` : '', c.splits ? `${c.splits} Splits` : ''].filter(Boolean).join(', ');
  return `${c.accounts} Konten · ${c.categories} Kategorien in ${c.groups} Gruppen${c.hiddenCategories ? ` (${c.hiddenCategories} ausgeblendet)` : ''} · ${c.transactions} Buchungen${inner ? ` (davon ${inner})` : ''}${c.folded ? ` · ${c.folded} ältere Buchungen im Startsaldo zusammengefasst` : ''}`;
}

/** Öffnet den Import. Gibt true zurück, wenn importiert wurde. */
export function openYnabImport() {
  const today = todayISO();
  const st = { step: 0, files: { register: null, plan: null }, rejected: [], mode: 'fresh', dateFormat: 'auto', prep: null, cfg: null, built: null, error: '', done: false };
  return modal('Einmaliger YNAB-Import', '<div id="yi"></div>', (d, close) => {
    const root = d.querySelector('#yi');
    const STEPS = ['Dateien', 'Konten', 'Kontrolle', 'Fertig'];
    const dots = () => `<ol class="steps">${STEPS.map((n, i) => `<li class="${i === st.step ? 'on' : i < st.step ? 'done' : ''}">${i + 1}. ${n}</li>`).join('')}</ol>`;
    const err = () => (st.error ? `<p class="err" role="alert">${esc(st.error)}</p>` : '');

    function prepare() {
      st.error = '';
      try {
        st.prep = prepareImport(st.files, { dateFormat: st.dateFormat });
        st.cfg = accountConfig(st.prep, st.mode, today);
      } catch (e) { st.prep = null; st.error = e.message; }
      return !!st.prep;
    }

    function draw() {
      let body = '';
      if (st.step === 0) {
        const fileRow = (label, f) => `<li>${f ? '✓' : '○'} <b>${label}:</b> ${f ? esc(f.name) + ` <small>(${f.encoding})</small>` : 'noch nicht gewählt'}</li>`;
        body = `<p>Übernimmt Konten, Kategorien, Buchungen und monatliche Zuweisungen aus YNAB. Das ist ein <b>einmaliger Umstieg</b> (kein Bank-Import).</p>
          <ol class="muted"><li>In YNAB im Browser: Menü neben dem Namen deines Plans → <b>«Export Plan»</b>.</li><li>Du bekommst zwei Dateien: die <b>Plan-Datei</b> (Monate) und die <b>Register-Datei</b> (Buchungen). Wähle beide hier aus (mit gedrückter Strg-/Umschalttaste gleichzeitig, oder nacheinander).</li></ol>
          <p class="muted">Die Dateien werden nur auf diesem Gerät gelesen, nichts wird hochgeladen. Es sind Finanzdaten: nicht in ein öffentliches Repo legen.</p>
          <ul class="filelist">${fileRow('Register (Buchungen)', st.files.register)}${fileRow('Plan (Monate)', st.files.plan)}${st.rejected.map((r) => `<li class="neg">✗ ${esc(r.name)}: nicht erkannt${r.headers.length ? ' (Spalten: ' + esc(r.headers.slice(0, 8).join(', ')) + ')' : ''}</li>`).join('')}</ul>
          <div class="actions wrap"><button class="btn" data-y="pick">Dateien wählen …</button></div>
          <h3 class="sub">Was soll übernommen werden?</h3>
          <label class="opt"><input type="radio" name="mode" value="fresh" ${st.mode === 'fresh' ? 'checked' : ''}><span><b>Neustart ab diesem Monat (empfohlen)</b><small>Pro Konto der aktuelle Saldo als Startsaldo, pro Kategorie das aktuelle «Verfügbar» als Startwert. Keine alten Buchungen. Passt sauber zu deiner Regel, dass ein Minus mitgenommen wird.</small></span></label>
          <label class="opt"><input type="radio" name="mode" value="full" ${st.mode === 'full' ? 'checked' : ''}><span><b>Ganze Historie</b><small>Alle Buchungen und alle monatlichen Zuweisungen. Alte Monate können bei «Verfügbar» von YNAB abweichen, weil YNAB ein Minus am Monatsende auf 0 setzt und die App es mitnimmt.</small></span></label>
          <label class="f"><span>Datumsformat in den Dateien</span><select name="dfmt">${Object.entries(FORMATS).map(([k, v]) => `<option value="${k}"${st.dateFormat === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
          ${err()}<div class="actions"><span class="grow"></span><button class="btn primary" data-y="next0" ${st.files.register && st.files.plan ? '' : 'disabled'}>Weiter</button></div>`;
      } else if (st.step === 1) {
        const p = st.prep, di = p.dateInfo;
        body = `<p>Die Dateien enthalten <b>${p.rows.length} Buchungen</b> von ${formatDate(p.firstDate)} bis ${formatDate(p.lastDate)} und ${p.planMonths.length} Monate Plan${p.planMonths.length ? ` (${formatMonth(p.planMonths[0])} bis ${formatMonth(p.planMonths[p.planMonths.length - 1])})` : ''}.
          Datumsformat: ${esc(FORMATS[di.format])}${di.ambiguous ? ' <b class="gwarn">(nicht eindeutig, bitte prüfen)</b>' : ''}.</p>
          ${p.warnings.length ? `<ul class="warns">${p.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
          <p class="muted">Der Export sagt nicht, welcher Typ ein Konto ist. Bitte prüfen: «im Budget» heisst, das Geld wird von dir verteilt (bei YNAB: Budget-Konto; Konten ohne Kategorien gelten als «ausserhalb», wie bei YNAB die Tracking-Konten).</p>
          <div class="acctable">${st.cfg.map((a, i) => `<div class="acfg"><label class="chk"><input type="checkbox" data-i="${i}" data-k="include" ${a.include ? 'checked' : ''}><span><b>${esc(a.name)}</b><small>${a.count} Buchungen · Saldo CHF ${money(a.balance)}</small></span></label>
            <select data-i="${i}" data-k="type" aria-label="Typ">${Object.entries(ACCOUNT_TYPES).map(([k, v]) => `<option value="${k}"${a.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
            <label class="chk"><input type="checkbox" data-i="${i}" data-k="onBudget" ${a.onBudget ? 'checked' : ''}><span>im Budget</span></label></div>`).join('')}</div>
          ${st.mode === 'fresh' ? '<p class="muted">Konten mit Saldo 0 und ohne spätere Buchungen sind im Neustart-Modus abgewählt.</p>' : ''}
          ${err()}<div class="actions"><button class="btn" data-y="back">Zurück</button><span class="grow"></span><button class="btn primary" data-y="next1">Weiter zur Kontrolle</button></div>`;
      } else if (st.step === 2) {
        const { report: r } = st.built, c = r.counts;
        const accRows = r.accounts.map((a) => `<tr><td>${esc(a.name)}<small>${esc(ACCOUNT_TYPES[a.type])}${a.onBudget ? '' : ' · ausserhalb'}</small></td><td class="num">${money(a.balance)}</td><td class="num">${money(a.ynab)}</td><td class="${a.balance === a.ynab ? 'pos' : 'neg'}">${a.balance === a.ynab ? '✓' : 'Abweichung'}</td></tr>`).join('');
        const dev = r.deviations;
        body = `<p><b>Kontrolle vor dem Import.</b> Noch nichts ist gespeichert.</p>
          <div class="card sumbox"><b>${r.mode === 'fresh' ? 'Neustart ab ' + formatMonth(r.month) : 'Ganze Historie'}</b>
            <span>${esc(counts(c))}</span>
            <span>Zu verteilen danach: <b>CHF ${money(r.toAssign)}</b> (${formatMonth(r.month)})</span></div>
          <h3 class="sub">Kontosalden</h3>
          <table class="chk-table"><thead><tr><th>Konto</th><th class="num">App</th><th class="num">YNAB</th><th></th></tr></thead><tbody>${accRows}</tbody></table>
          <h3 class="sub">Verfügbar je Kategorie, ${formatMonth(r.month)}</h3>
          ${dev.length ? `<p class="muted">Hier weicht die App von YNAB ab (${dev.length}). Das ist bei der ganzen Historie erwartbar: YNAB setzt ein Minus am Monatsende auf 0, die App nimmt es mit.</p>
            <table class="chk-table"><thead><tr><th>Kategorie</th><th class="num">App</th><th class="num">YNAB</th></tr></thead><tbody>${dev.slice(0, 40).map((x) => `<tr><td>${esc(x.category)}<small>${esc(x.group)}</small></td><td class="num ${x.ours < 0 ? 'neg' : ''}">${money(x.ours)}</td><td class="num">${money(x.ynab)}</td></tr>`).join('')}</tbody></table>${dev.length > 40 ? `<p class="muted">… und ${dev.length - 40} weitere.</p>` : ''}`
            : '<p class="pos">✓ Alle Kategorien stimmen mit YNAB überein.</p>'}
          ${r.warnings.length ? `<h3 class="sub">Hinweise</h3><ul class="warns">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
          <p class="muted">Der Import <b>ersetzt alle Daten</b> auf diesem Gerät${store.isEmpty() ? '' : ' (es sind schon Daten vorhanden, auch geplante Buchungen)'}. Der bisherige Stand wird zwischengespeichert und lässt sich unter Mehr → «Vorherigen Stand wiederherstellen» zurückholen.</p>
          ${err()}<div class="actions wrap"><button class="btn" data-y="back">Zurück</button>${store.isEmpty() ? '' : '<button class="btn" data-y="backup">Bisherigen Stand als Datei sichern</button>'}<span class="grow"></span><button class="btn primary" data-y="run">Jetzt importieren</button></div>`;
      } else {
        body = `<div class="empty small"><h2>Import abgeschlossen ✓</h2><p>Als Nächstes fehlen noch die <b>geplanten Buchungen</b> (Miete, Abos, Krankenkasse …). Sie sind nicht im YNAB-Export. Tippe die Liste aus der YNAB-Ansicht «Scheduled» mit der Schnellerfassung ab.</p></div>
          <div class="actions col"><button class="btn primary" data-y="sched">Geplante Buchungen erfassen</button><button class="btn" data-y="budget">Zum Budget</button></div>`;
      }
      root.innerHTML = dots() + body;
    }

    root.addEventListener('change', (e) => {
      if (e.target.name === 'mode') { st.mode = e.target.value; if (st.prep) st.cfg = accountConfig(st.prep, st.mode, today); }
      else if (e.target.name === 'dfmt') { st.dateFormat = e.target.value; }
      else if (e.target.dataset.k) { const a = st.cfg[+e.target.dataset.i], k = e.target.dataset.k; a[k] = k === 'type' ? e.target.value : e.target.checked; }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-y]'); if (!b) return;
      const y = b.dataset.y;
      if (y === 'pick') {
        const picked = await pickFiles(); if (!picked.length) return;
        st.error = ''; st.rejected = [];
        for (const f of picked) {
          const r = readExportFile(f.name, f.buffer);
          if (r.kind) st.files[r.kind] = r; else st.rejected.push({ name: f.name, headers: r.headers });
        }
        draw();
      } else if (y === 'next0') { if (prepare()) { st.step = 1; } draw(); }
      else if (y === 'back') { st.step--; st.error = ''; draw(); }
      else if (y === 'next1') {
        if (!st.cfg.some((a) => a.include)) { st.error = 'Bitte mindestens ein Konto übernehmen.'; return draw(); }
        try { st.built = buildImport(st.prep, { mode: st.mode, today, accounts: st.cfg }); st.error = ''; st.step = 2; }
        catch (x) { st.error = x.message; }
        draw();
      } else if (y === 'backup') { download('budget-vor-import-' + today + '.json', JSON.stringify(store.makeDocument(), null, 1)); toast('Bisheriger Stand gesichert.'); }
      else if (y === 'run') {
        if (!store.isEmpty() && !await confirmDialog('Alle aktuellen Daten auf diesem Gerät werden durch den YNAB-Import ersetzt. Der jetzige Stand wird zwischengespeichert.', 'Importieren', { danger: true, title: 'Daten ersetzen' })) return;
        b.disabled = true;
        try { await store.replaceState(st.built.state, { reason: 'Vor dem YNAB-Import' }); }
        catch (x) { st.error = 'Import fehlgeschlagen: ' + x.message; b.disabled = false; return draw(); }
        st.done = true; st.step = 3; draw();
      } else if (y === 'sched') { close(true); nav.go('#geplant'); }
      else if (y === 'budget') { close(true); nav.go('#budget'); }
    });
    draw();
  }, { wide: true }).then(() => st.done);
}
