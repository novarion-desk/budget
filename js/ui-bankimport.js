// Bank-Import: Kontoauszug (CSV oder camt.053) wählen, prüfen, übernehmen.
import { esc, modal, toast } from './dom.js';
import * as store from './store.js';
import { actions, accountOptions } from './ui-common.js';
import { readBankFile, bankItems } from './bankimport.js';
import { applyTxImport } from './aiimport.js';
import { mountReview, txReviewHtml, txReviewCollect } from './ui-aiimport.js';
import { mainAccount } from './model.js';

export function bankImportCardHtml() {
  return `<h2 class="sec">Kontoauszug importieren</h2>
    <div class="card"><p class="muted">Lade in deinem E-Banking den Kontoauszug als <b>CSV</b> oder <b>camt.053 (XML)</b> herunter und wähle die Datei hier. Die Kategorie wird aus deinen früheren Buchungen vorgeschlagen, bereits vorhandene Buchungen sind nicht angehakt. Die Datei bleibt auf deinem Gerät.</p>
      <div class="actions wrap"><button class="btn" data-act="bank-import">Kontoauszug wählen</button></div></div>`;
}

actions['bank-import'] = (el) => {
  const s0 = store.get();
  const open = s0.accounts.filter((a) => !a.closed);
  if (!open.length) { toast('Lege zuerst ein Konto an.', 'err'); return; }
  const pre = (el && el.dataset && el.dataset.acc) || (mainAccount(s0) || open[0]).id;
  const html = `<div id="step1"><label class="f"><span>Für welches Konto?</span><select name="acc">${accountOptions(s0, pre)}</select></label>
    <label class="f"><span>Kontoauszug (CSV oder XML)</span><input type="file" name="file" accept=".csv,.txt,.xml,text/csv,text/xml,application/xml"></label>
    <p class="muted">Unterstützt: PostFinance, UBS, Raiffeisen, ZKB und ähnliche CSV mit Datum, Text und Betrag (oder Belastung/Gutschrift), sowie camt.053.</p>
    <p class="err" id="berr" role="alert" hidden></p>
    <div class="actions"><span class="grow"></span><button type="button" class="btn primary" id="bgo">Weiter</button></div></div><div id="step2" hidden></div>`;
  return modal('Kontoauszug importieren', html, (d, close) => {
    const s1 = d.querySelector('#step1'), s2 = d.querySelector('#step2'), err = d.querySelector('#berr');
    d.querySelector('#bgo').addEventListener('click', async () => {
      err.hidden = true;
      const file = d.querySelector('[name=file]').files[0];
      if (!file) { err.textContent = 'Bitte eine Datei wählen.'; err.hidden = false; return; }
      try {
        const res = readBankFile(file.name, new Uint8Array(await file.arrayBuffer()));
        if (!res.rows.length) throw new Error('Ich finde keine Buchungen in dieser Datei.');
        const s = store.get();
        const items = bankItems(s, res.rows, d.querySelector('[name=acc]').value);
        const warnings = [`${res.kind === 'camt' ? 'camt.053' : 'CSV'}: ${items.length} Buchungen gefunden.`];
        const bad = items.filter((x) => x.error).length; if (bad) warnings.push(`${bad} Zeile${bad === 1 ? '' : 'n'} mit Fehler (rot), bitte korrigieren oder abwählen.`);
        const dup = items.filter((x) => x.duplicate).length; if (dup) warnings.push(`${dup} schon vorhanden (nicht angehakt).`);
        mountReview({ s1, s2, close, prep: { items, warnings }, listHtml: txReviewHtml, collect: txReviewCollect, apply: (st, p, keys) => `${applyTxImport(st, p.items, keys, { cleared: true })} Buchungen übernommen (als abgeglichen markiert).`, doneText: 'Übernommen.' });
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }, { wide: true });
};
