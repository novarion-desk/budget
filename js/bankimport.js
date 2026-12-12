// Bank-Import: Kontoauszug als CSV (verschiedene Schweizer Formate) oder camt.053 (XML). Rein, ohne Browser, testbar.
// Ablauf: readBankFile() -> Zeilen {date, amount (Rappen), text, memo}  ->  bankItems() (Kategorie vorschlagen, Doppelte erkennen)
// Die Oberfläche zeigt dieselbe Prüfliste wie beim KI-Import und übernimmt mit applyTxImport().
import { parseDelimited, parseMoney, detectDateFormat, parseDateWith, decodeText } from './ynab.js';
import { suggestCategory, INCOME, mainAccount } from './model.js';

const norm = (x) => String(x || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const clean = (x) => String(x || '').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ CSV
const HEAD = {
  date: [/^buchungsdatum/, /^datum/, /^date/, /^booking ?date/, /^abschlussdatum/, /^transaktionsdatum/, /^valuta/, /^valutadatum/],
  amount: [/^betrag/, /^amount/, /^einzelbetrag/],
  debit: [/^belastung/, /^lastschrift/, /^soll/, /^debit/, /^ausgabe/],
  credit: [/^gutschrift/, /^haben/, /^credit/, /^einnahme/],
  text: [/^avisierungstext/, /^buchungstext/, /^booking ?text/, /^beschreibung/, /^description/, /^text/, /^verwendungszweck/, /^mitteilung/, /^details/, /^zahlungsempf/, /^empf(ä|a)nger/, /^auftraggeber/, /^name/]
};
function findCols(headers, kind) {
  const out = [];
  headers.forEach((h, i) => { const n = norm(h); if (HEAD[kind].some((r) => r.test(n))) out.push(i); });
  return out;
}

/** CSV lesen und die Spalten erraten. Gibt {headers, rows, mapping, dateFormat} zurück. mapping: {date, amount, debit, credit, texts[]} (Spaltenindex oder -1). */
export function parseBankCsv(text) {
  const all = parseDelimited(text);
  // Kopfzeile: erste Zeile mit einer Datums- und einer Betragsspalte (Banken schreiben oft Metadaten davor)
  let hi = all.findIndex((r) => findCols(r, 'date').length && (findCols(r, 'amount').length || findCols(r, 'debit').length || findCols(r, 'credit').length));
  if (hi < 0) throw new Error('Ich finde keine Spalten für Datum und Betrag. Ist das ein Kontoauszug als CSV?');
  const headers = all[hi].map((h) => String(h).trim());
  const rows = all.slice(hi + 1).filter((r) => r.length > 1);
  const dates = findCols(headers, 'date');
  // bevorzugt «Buchungsdatum» vor «Valuta»
  const date = dates.find((i) => /^(buchungs|booking|datum|date|abschluss|transaktion)/.test(norm(headers[i]))) ?? dates[0];
  const amount = findCols(headers, 'amount')[0] ?? -1;
  const debit = findCols(headers, 'debit')[0] ?? -1;
  const credit = findCols(headers, 'credit')[0] ?? -1;
  const texts = findCols(headers, 'text');
  const dateFormat = detectDateFormat(rows.map((r) => String(r[date] || '').trim()).filter(Boolean));
  return { headers, rows, mapping: { date, amount, debit, credit, texts }, dateFormat };
}

/** Zeilen mit der (ggf. vom Benutzer angepassten) Zuordnung in {date, amount, text, memo} umsetzen. Zeilen ohne Datum (Summen) fallen weg. */
export function bankRowsFromCsv(parsed, mapping = parsed.mapping) {
  const out = [];
  const fmt = parsed.dateFormat.format;
  for (const r of parsed.rows) {
    const date = parseDateWith(String(r[mapping.date] || '').trim().split(' ')[0], fmt);
    if (!date) continue;
    let amount = null;
    if (mapping.amount >= 0 && String(r[mapping.amount] || '').trim()) amount = parseMoney(r[mapping.amount]);
    else {
      const d = mapping.debit >= 0 ? parseMoney(r[mapping.debit]) : 0, c = mapping.credit >= 0 ? parseMoney(r[mapping.credit]) : 0;
      if (d == null || c == null) amount = null; else amount = Math.abs(c) - Math.abs(d);
    }
    const parts = mapping.texts.map((i) => clean(r[i])).filter(Boolean);
    out.push({ date, amount, text: parts[0] || '', memo: parts.slice(1).join(' · ') });
  }
  return out;
}

// ------------------------------------------------------------------ camt.053
const strip = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
const blocks = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map((m) => m[1]);
const first = (xml, name) => blocks(xml, name)[0];

/** camt.053 (XML) -> Zeilen. Gegenpartei: bei Belastung der Zahlungsempfänger, bei Gutschrift der Zahlende. */
export function parseCamt053(xml) {
  const entries = blocks(xml, 'Ntry');
  if (!entries.length) throw new Error('In dieser XML-Datei stehen keine Buchungen (camt.053 erwartet).');
  const out = [];
  for (const e of entries) {
    const amtTag = e.match(/<(?:\w+:)?Amt\b[^>]*>([^<]+)</);
    if (!amtTag) continue;
    const cents = parseMoney(amtTag[1]);
    if (cents == null) continue;
    const debit = strip(first(e, 'CdtDbtInd')).trim() === 'DBIT';
    const rev = /^true$/i.test(strip(first(e, 'RvslInd')).trim());
    const dateStr = strip(first(first(e, 'BookgDt') || '', 'Dt') || first(first(e, 'BookgDt') || '', 'DtTm') || first(first(e, 'ValDt') || '', 'Dt') || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const party = first(e, debit ? 'Cdtr' : 'Dbtr');
    const name = clean(strip(first(party || '', 'Nm')));
    const ustrd = blocks(e, 'Ustrd').map((x) => clean(strip(x))).filter(Boolean).join(' ');
    const addl = clean(strip(first(e, 'AddtlNtryInf')));
    const amount = (debit !== rev ? -1 : 1) * Math.abs(cents);
    out.push({ date: dateStr, amount, text: name || addl || ustrd, memo: [name ? (ustrd || addl) : (ustrd ? addl : '')].filter(Boolean).join(' ') });
  }
  return out;
}

/** Datei (Name + Bytes) -> {kind: 'csv'|'camt', parsed?, rows}. */
export function readBankFile(name, bytes) {
  const { text } = decodeText(bytes);
  if (/^\s*</.test(text) || /\.xml$/i.test(name)) return { kind: 'camt', rows: parseCamt053(text) };
  const parsed = parseBankCsv(text);
  return { kind: 'csv', parsed, rows: bankRowsFromCsv(parsed) };
}

// ------------------------------------------------------------------ Prüfliste
/** Zeilen -> Einträge für die Prüfliste (gleiche Form wie parseTxImport): Kategorie aus früheren Buchungen vorschlagen, Doppelte erkennen. */
export function bankItems(s, rows, accountId) {
  const acc = s.accounts.find((a) => a.id === accountId) || mainAccount(s);
  return rows.map((r, i) => {
    const payee = clean(r.text).slice(0, 80);
    let categoryId = '';
    if (r.amount != null && acc && acc.onBudget) {
      if (r.amount > 0) categoryId = INCOME;
      else { const sg = suggestCategory(s, payee, { type: 'out' }); categoryId = sg ? sg.categoryId : ''; }
    }
    let error = '';
    if (r.amount == null) error = 'Betrag nicht lesbar.'; else if (r.amount === 0) error = 'Betrag ist 0.';
    const duplicate = !error && acc && s.transactions.some((t) => t.accountId === acc.id && t.date === r.date && t.amount === r.amount && norm(t.payee) === norm(payee));
    return { key: 't' + i, date: r.date, amount: r.amount, payee, categoryId, categoryGuess: '', accountId: acc ? acc.id : '', memo: clean(r.memo).slice(0, 120), duplicate, error };
  });
}
