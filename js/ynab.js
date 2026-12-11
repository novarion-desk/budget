// Einmalige Übernahme aus YNAB (Export Plan: Plan-Datei und Register-Datei) und Import geplanter Buchungen aus der YNAB-API.
// Reines JavaScript ohne Browser-Abhängigkeiten (testbar). Beträge werden zu ganzen Rappen.
//
// Ablauf:  readExportFile() je Datei  ->  prepareImport() (lesen, prüfen)  ->  buildImport() (neuer Zustand + Bericht)
// Der neue Zustand wird NICHT hier gespeichert: die Oberfläche zeigt erst die Vorschau und ersetzt dann den Zustand
// (store.replaceState legt den bisherigen Stand als «vorheriger Stand» ab).
import {
  emptyState, uid, INCOME, monthView, accountBalance, ACCOUNT_TYPES
} from './model.js';
import { lastDayOfMonth, addDays } from './format.js';
import { addScheduled } from './scheduled.js';

// ---------------------------------------------------------------- Dateien lesen
/** Bytes -> Text: UTF-16 (mit BOM), UTF-8, sonst Windows-1252. */
export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text, encoding;
  if (u8[0] === 0xFF && u8[1] === 0xFE) { text = new TextDecoder('utf-16le').decode(u8.subarray(2)); encoding = 'UTF-16'; }
  else if (u8[0] === 0xFE && u8[1] === 0xFF) { text = new TextDecoder('utf-16be').decode(u8.subarray(2)); encoding = 'UTF-16'; }
  else {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(u8); encoding = 'UTF-8'; }
    catch { text = new TextDecoder('windows-1252').decode(u8); encoding = 'Windows-1252'; }
  }
  return { text: text.replace(/^﻿/, ''), encoding };
}

/** Trennzeichen aus der ersten Zeile (ausserhalb von Anführungszeichen) erkennen: Komma, Semikolon oder Tab. */
export function detectDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const ch of text.slice(0, 4000)) {
    if (ch === '"') q = !q;
    else if (!q && (ch === '\n' || ch === '\r')) { if (counts[',']+counts[';']+counts['\t']) break; }
    else if (!q && ch in counts) counts[ch]++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] ? best[0] : ',';
}

/** CSV/TSV -> Zeilen aus Feldern. Unterstützt Anführungszeichen, doppelte Anführungszeichen, Zeilenumbrüche in Feldern. */
export function parseDelimited(text, delimiter = detectDelimiter(text)) {
  const rows = [];
  let row = [], field = '', q = false, i = 0;
  const endRow = () => { row.push(field); field = ''; if (row.some((c) => c.trim() !== '')) rows.push(row); row = []; };
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"' && field === '') q = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') endRow();
    else if (ch === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else field += ch;
    i++;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

const normHeader = (h) => String(h).replace(/^﻿/, '').toLowerCase().replace(/[^a-zäöüéèà/]+/g, ' ').trim();
const REGISTER_COLS = ['account', 'date', 'outflow', 'inflow'];
const PLAN_COLS = ['month', 'category', 'budgeted', 'available'];

/** Tabelle mit Spaltennamen (klein, ohne Sonderzeichen). Unbekannte Spalten bleiben erhalten und werden später ignoriert. */
export function parseTable(text) {
  const raw = parseDelimited(text);
  if (!raw.length) return { headers: [], rows: [] };
  const headers = raw[0].map(normHeader);
  const rows = raw.slice(1).map((r) => { const o = {}; headers.forEach((h, i) => { if (h && !(h in o)) o[h] = (r[i] ?? '').trim(); }); return o; });
  return { headers, rows };
}

/** 'register', 'plan' oder null (Datei erkannt?). */
export function detectKind(table) {
  const has = (cols) => cols.every((c) => table.headers.includes(c) || (c === 'category' && table.headers.includes('category group/category')));
  if (has(REGISTER_COLS)) return 'register';
  if (has(PLAN_COLS)) return 'plan';
  return null;
}

/** Eine Exportdatei lesen. Gibt {name, kind, table, encoding, headers} zurück; kind = null, wenn die Datei nicht erkannt wurde. */
export function readExportFile(name, bytes) {
  const { text, encoding } = decodeText(bytes);
  const table = parseTable(text);
  return { name, kind: detectKind(table), table, encoding, headers: table.headers };
}

// ---------------------------------------------------------------- Zahlen und Daten
/** Betrag tolerant lesen: «1'234.50», «1,234.50», «1.234,50», «12,5», «CHF 12.50», «(5.00)». Leer = 0, Unlesbares = null. */
export function parseMoney(input) {
  if (input == null) return 0;
  let s = String(input).trim();
  if (s === '') return 0;
  s = s.replace(/[.,]-$/, '');                         // «5.-» = 5 Franken
  let neg = /^\(.*\)$/.test(s);
  if (/[-−–]/.test(s)) neg = true;
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  let dec = -1;
  if (lastDot >= 0 && lastComma >= 0) dec = Math.max(lastDot, lastComma);
  else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',', idx = s.lastIndexOf(sep);
    // Ein einzelnes Trennzeichen mit genau drei Ziffern danach ist ein Tausendertrenner («1,234» = 1234).
    if (s.split(sep).length === 2 && s.length - idx - 1 !== 3) dec = idx;
  }
  const digits = (x) => x.replace(/[^\d]/g, '');
  const int = digits(dec >= 0 ? s.slice(0, dec) : s) || '0';
  let frac = dec >= 0 ? digits(s.slice(dec + 1)) : '';
  if (frac.length > 2) { if (/[1-9]/.test(frac.slice(2))) return null; frac = frac.slice(0, 2); }
  const cents = parseInt(int, 10) * 100 + parseInt((frac + '00').slice(0, 2), 10);
  if (!Number.isSafeInteger(cents)) return null;
  return neg ? -cents : cents;
}

const realISO = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
};
const fullYear = (y) => (y < 100 ? 2000 + y : y);

/**
 * Datumsformat der Datei bestimmen: 'ymd', 'dmy' oder 'mdy'. Ist es nicht eindeutig (nur Tage und Monate bis 12),
 * wird TT/MM/JJJJ angenommen und `ambiguous` gesetzt, damit die Oberfläche es anzeigen kann.
 */
export function detectDateFormat(samples) {
  let ymd = false, dmy = false, mdy = false;
  for (const s of samples) {
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(s)) { ymd = true; continue; }
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
    if (!m) continue;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  if (ymd && !dmy && !mdy) return { format: 'ymd', ambiguous: false };
  if (dmy && !mdy) return { format: 'dmy', ambiguous: false };
  if (mdy && !dmy) return { format: 'mdy', ambiguous: false };
  return { format: 'dmy', ambiguous: !dmy && !mdy, inconsistent: dmy && mdy };
}

/** Datum -> «YYYY-MM-DD» oder null. */
export function parseDateWith(str, format) {
  const s = String(str || '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return realISO(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const a = +m[1], b = +m[2], y = fullYear(+m[3]);
  return format === 'mdy' ? realISO(y, a, b) : realISO(y, b, a);
}

const MONTH_NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
/** Monat der Plan-Datei -> «YYYY-MM»: «2026-03», «Mar 2026», «März 2026», «03/2026», oder ein volles Datum. */
export function parseMonthValue(str, format = 'dmy') {
  const s = String(str || '').trim();
  let m = /^(\d{4})-(\d{1,2})(-\d{1,2})?$/.exec(s);
  if (m && +m[2] >= 1 && +m[2] <= 12) return m[1] + '-' + m[2].padStart(2, '0');
  m = /^([A-Za-zÄÖÜäöü]+)\.?[\s'-]*(\d{4}|\d{2})$/.exec(s);
  if (m) {
    const mo = MONTH_NAMES[m[1].slice(0, 3).toLowerCase().replace('ä', 'a')];
    if (mo) return String(fullYear(+m[2])).padStart(4, '0') + '-' + String(mo).padStart(2, '0');
  }
  m = /^(\d{1,2})[./-](\d{4})$/.exec(s);
  if (m && +m[1] >= 1 && +m[1] <= 12) return m[2] + '-' + m[1].padStart(2, '0');
  const d = parseDateWith(s, format);
  return d ? d.slice(0, 7) : null;
}

// ---------------------------------------------------------------- Register und Plan
const INFLOW_RE = /^(inflow\s*:\s*)?(ready to assign|zu verteilen)$/i;
const isInflow = (group, cat) => INFLOW_RE.test(cat.trim()) || /^inflow$/i.test(group.trim());
const HIDDEN_GROUP_RE = /^(hidden categories|ausgeblendete kategorien)$/i;
const TRANSFER_RE = /^\s*(?:transfer|überweisung)\s*:\s*(.+?)\s*$/i;
const START_RE = /^\s*(starting balance|startsaldo)\s*$/i;
const SPLIT_RE = /^\s*Split\s*\((\d+)\s*\/\s*(\d+)\)\s?-?\s?/i;

function catParts(r) {
  let group = r['category group'] || '', cat = r['category'] || '';
  const combined = r['category group/category'] || '';
  if (!cat && combined) {
    const m = /^(.*?):\s(.*)$/.exec(combined);
    if (m) { group = m[1]; cat = m[2]; } else cat = combined;
  }
  return { group: group.trim(), cat: cat.trim() };
}

const pushWarn = (list, text) => { if (list.length < 40) list.push(text); else if (list.length === 40) list.push('… weitere Warnungen nicht angezeigt.'); };

/**
 * Register- und Plan-Datei prüfen und in Zeilen umwandeln.
 * files: {register: readExportFile-Ergebnis, plan: readExportFile-Ergebnis}; options.dateFormat: 'auto' | 'dmy' | 'mdy' | 'ymd'.
 */
export function prepareImport(files, { dateFormat = 'auto' } = {}) {
  const warnings = [];
  const { register, plan } = files;
  if (!register || register.kind !== 'register') throw new Error('Die Register-Datei fehlt (die Datei mit den Buchungen: Account, Date, Payee, Outflow, Inflow).');
  if (!plan || plan.kind !== 'plan') throw new Error('Die Plan-Datei fehlt (die Datei mit den Monaten: Month, Category, Budgeted, Activity, Available).');
  const dates = register.table.rows.map((r) => r['date']).filter(Boolean);
  const det = detectDateFormat(dates);
  const format = dateFormat === 'auto' ? det.format : dateFormat;
  const dateInfo = { format, detected: det.format, ambiguous: dateFormat === 'auto' && det.ambiguous, inconsistent: !!det.inconsistent };
  if (dateInfo.ambiguous) pushWarn(warnings, 'Das Datumsformat ist nicht eindeutig. Angenommen: TT/MM/JJJJ. Bitte die Datumsbereiche in der Vorschau prüfen und bei Bedarf umstellen.');
  if (dateInfo.inconsistent) pushWarn(warnings, 'Die Datumsangaben sind uneinheitlich (Tage und Monate über 12 an beiden Stellen). Bitte das Format von Hand wählen.');

  const rows = [];
  let bad = 0;
  register.table.rows.forEach((r, n) => {
    const date = parseDateWith(r['date'], format);
    const out = parseMoney(r['outflow']), inn = parseMoney(r['inflow']);
    if (!r['account'] || !date || out == null || inn == null) { bad++; if (bad <= 5) pushWarn(warnings, `Register, Zeile ${n + 2}: ungültiges Datum oder ungültiger Betrag, Zeile übersprungen.`); return; }
    const { group, cat } = catParts(r);
    rows.push({ n, account: r['account'], date, payee: r['payee'] || '', group, cat, memo: r['memo'] || '', amount: inn - out });
  });
  if (bad > 5) pushWarn(warnings, `Register: insgesamt ${bad} ungültige Zeilen übersprungen.`);

  const planRows = [];
  let badPlan = 0;
  plan.table.rows.forEach((r, n) => {
    const month = parseMonthValue(r['month'], format);
    const budgeted = parseMoney(r['budgeted']), available = parseMoney(r['available']), activity = parseMoney(r['activity']);
    const { group, cat } = catParts(r);
    if (!cat) return;
    if (!month || budgeted == null || available == null || activity == null) { badPlan++; if (badPlan <= 5) pushWarn(warnings, `Plan, Zeile ${n + 2}: ungültiger Monat oder Betrag, Zeile übersprungen.`); return; }
    planRows.push({ month, group, cat, budgeted, activity, available });
  });
  if (badPlan > 5) pushWarn(warnings, `Plan: insgesamt ${badPlan} ungültige Zeilen übersprungen.`);
  if (!rows.length) throw new Error('Im Register wurden keine lesbaren Buchungen gefunden.');

  const accounts = guessAccounts(rows);
  const sorted = rows.map((r) => r.date).sort();
  const months = [...new Set(planRows.map((r) => r.month))].sort();
  return { rows, planRows, accounts, warnings, dateInfo, firstDate: sorted[0], lastDate: sorted[sorted.length - 1], planMonths: months,
    encodings: { register: register.encoding, plan: plan.encoding } };
}

/** Kontoliste für den Import: im Neustart-Modus werden Konten mit Saldo 0 und ohne spätere Buchungen standardmässig nicht übernommen. */
export function accountConfig(prep, mode, today) {
  const cutoff = lastDayOfMonth(today.slice(0, 7));
  return prep.accounts.map((a) => ({ ...a, include: mode === 'full' || a.balance !== 0 || prep.rows.some((r) => r.account === a.name && r.date > cutoff) }));
}

/** Konten aus dem Register mit Vorschlag für Typ und «im Budget». Konten ohne jede Kategorie (ausser Überweisungen) gelten als ausserhalb. */
export function guessAccounts(rows) {
  const map = new Map();
  for (const r of rows) {
    let a = map.get(r.account);
    if (!a) map.set(r.account, a = { name: r.account, count: 0, balance: 0, withCategory: 0, nonTransfer: 0, lastDate: '' });
    a.count++; a.balance += r.amount;
    if (r.date > a.lastDate) a.lastDate = r.date;
    if (!TRANSFER_RE.test(r.payee)) { a.nonTransfer++; if (r.cat) a.withCategory++; }
  }
  return [...map.values()].map((a) => ({
    name: a.name, count: a.count, balance: a.balance,
    type: /(^|\b)(spar|saving|säule|3a)/i.test(a.name) ? 'savings' : /(^|\b)(bar|cash|portemonnaie|geldbeutel|wallet)/i.test(a.name) ? 'cash' : 'checking',
    onBudget: !(a.nonTransfer > 0 && a.withCategory === 0),
    include: true
  }));
}

// ---------------------------------------------------------------- Aufbau des neuen Zustands
/**
 * Baut aus den gelesenen Dateien einen neuen Zustand und einen Bericht (ohne etwas zu speichern).
 * options: {mode: 'fresh' | 'full', today: 'YYYY-MM-DD', accounts: [{name, type, onBudget, include}]}
 *   fresh: Neustart ab dem Monat von `today`: pro Konto der Saldo bis Monatsende als Startsaldo, pro Kategorie das Verfügbar
 *          dieses Monats als Zuweisung, keine alten Buchungen. Spätere (vorerfasste) Buchungen und Zuweisungen werden übernommen.
 *   full:  ganze Historie: alle Buchungen und alle monatlichen Zuweisungen.
 */
export function buildImport(prep, { mode = 'fresh', today, accounts: cfg = prep.accounts } = {}) {
  if (!today) throw new Error('Datum «heute» fehlt.');
  const warnings = [...prep.warnings];
  const fresh = mode === 'fresh';
  const M = today.slice(0, 7), cutoff = lastDayOfMonth(M);
  const s = emptyState();
  s.settings.wizardDone = true;

  // Konten
  const accByName = new Map();
  for (const c of cfg) {
    if (!c.include) continue;
    const a = { id: uid(), name: c.name, type: ACCOUNT_TYPES[c.type] ? c.type : 'checking', onBudget: !!c.onBudget, closed: false };
    s.accounts.push(a); accByName.set(c.name, a);
  }
  const rows = prep.rows.filter((r) => accByName.has(r.account));
  const skippedAccounts = prep.accounts.length - s.accounts.length;

  // Gruppen und Kategorien: Reihenfolge wie im Plan, dann was nur im Register vorkommt
  const groupByName = new Map(), catByKey = new Map(), catsByName = new Map();
  const getGroup = (name) => {
    const n = name || 'Importiert';
    let g = groupByName.get(n);
    if (!g) { g = { id: uid(), name: n, sort: s.groups.length, hidden: HIDDEN_GROUP_RE.test(n) }; s.groups.push(g); groupByName.set(n, g); }
    return g;
  };
  const getCat = (group, name) => {
    const key = group + '\u0000' + name;
    let c = catByKey.get(key);
    if (c) return c;
    if (!group) { const l = catsByName.get(name); if (l) return l[0]; }
    const g = getGroup(group);
    c = { id: uid(), name, groupId: g.id, sort: s.categories.filter((x) => x.groupId === g.id).length, hidden: g.hidden, goal: null };
    s.categories.push(c); catByKey.set(key, c);
    (catsByName.get(name) || catsByName.set(name, []).get(name)).push(c);
    return c;
  };
  for (const r of prep.planRows) if (!isInflow(r.group, r.cat)) getCat(r.group, r.cat);
  for (const r of rows) if (r.cat && !isInflow(r.group, r.cat)) getCat(r.group, r.cat);
  let fallbackCat = null, fallbackUses = 0;
  const fallback = () => { fallbackUses++; return (fallbackCat ||= getCat('Importiert', 'Nicht zugeordnet')).id; };
  const catIdOf = (r) => {
    if (!r.cat) return null;
    if (isInflow(r.group, r.cat)) return INCOME;
    return getCat(r.group, r.cat).id;
  };

  // Einheiten bilden: Splits zusammenführen, Überweisungen paaren
  const inSplit = new Set(), splitGroups = [];
  const buckets = new Map();
  for (const r of rows) {
    const m = SPLIT_RE.exec(r.memo);
    if (!m) continue;
    r.splitIdx = +m[1]; r.splitOf = +m[2]; r.lineMemo = r.memo.replace(SPLIT_RE, '');
    const key = [r.account, r.date, r.payee, r.splitOf].join('\u0000');
    (buckets.get(key) || buckets.set(key, []).get(key)).push(r);
  }
  let brokenSplits = 0;
  for (const list of buckets.values()) {
    let cur = null;
    for (const r of list) {
      if (r.splitIdx === 1) { if (cur) { brokenSplits += cur.length; } cur = [r]; }
      else if (cur && r.splitIdx === cur.length + 1) cur.push(r);
      else { brokenSplits++; continue; }
      if (cur && cur.length === r.splitOf) { splitGroups.push(cur); cur.forEach((x) => inSplit.add(x)); cur = null; }
    }
    if (cur) brokenSplits += cur.length;
  }
  if (brokenSplits) pushWarn(warnings, `${brokenSplits} Split-Zeilen waren unvollständig und werden als einzelne Buchungen übernommen.`);

  const pairs = [], paired = new Set();
  const pending = new Map();
  const key = (date, from, to, amt) => [date, from, to, amt].join('\u0000');
  for (const r of rows) {
    if (inSplit.has(r)) continue;
    const t = TRANSFER_RE.exec(r.payee);
    if (!t || START_RE.test(r.payee)) continue;
    r.transferTo = t[1];
    const counter = pending.get(key(r.date, r.transferTo, r.account, -r.amount));
    if (counter && counter.length) {
      const other = counter.shift();
      pairs.push([other, r]); paired.add(other); paired.add(r);
    } else {
      const k = key(r.date, r.account, r.transferTo, r.amount);
      (pending.get(k) || pending.set(k, []).get(k)).push(r);
    }
  }

  // Salden aus dem Register (zur Kontrolle) und Startsalden im Neustart-Modus
  const ynabBalance = new Map(s.accounts.map((a) => [a.id, 0]));
  const startBalance = new Map(s.accounts.map((a) => [a.id, 0]));
  for (const r of rows) {
    const a = accByName.get(r.account);
    ynabBalance.set(a.id, ynabBalance.get(a.id) + r.amount);
    if (fresh && r.date <= cutoff) startBalance.set(a.id, startBalance.get(a.id) + r.amount);
  }

  // Buchungen
  const units = [];
  for (const g of splitGroups) units.push({ at: g[0].n, kind: 'split', rows: g });
  for (const p of pairs) units.push({ at: Math.min(p[0].n, p[1].n), kind: 'pair', rows: p });
  for (const r of rows) if (!inSplit.has(r) && !paired.has(r)) units.push({ at: r.n, kind: 'plain', rows: [r] });
  units.sort((a, b) => a.at - b.at);

  let folded = 0, zero = 0, nTransfers = 0, nSplits = 0, orphanTransfers = 0;
  const mkTxn = (a, r, extra) => ({
    id: uid(), accountId: a.id, date: r.date, payee: r.payee, categoryId: null, memo: r.memo, amount: r.amount, splits: null,
    transferAccountId: null, transferTxnId: null, kind: 'normal', ...extra
  });
  const out = [];
  for (const u of units) {
    const first = u.rows[0];
    if (fresh && first.date <= cutoff) { folded += u.rows.length; continue; }
    if (u.kind === 'pair') {
      const [x, y] = u.rows;
      if (x.amount === 0) { zero++; continue; }
      const ax = accByName.get(x.account), ay = accByName.get(y.account);
      const cross = ax.onBudget !== ay.onBudget;
      const a = mkTxn(ax, x, { payee: 'Überweisung: ' + ay.name }), b = mkTxn(ay, y, { payee: 'Überweisung: ' + ax.name });
      a.transferAccountId = ay.id; b.transferAccountId = ax.id; a.transferTxnId = b.id; b.transferTxnId = a.id;
      if (cross) {
        const budgetRow = ax.onBudget ? x : y, otherRow = ax.onBudget ? y : x;
        const cat = catIdOf(budgetRow) || catIdOf(otherRow) || fallback();
        (ax.onBudget ? a : b).categoryId = cat;
      }
      out.push(a, b); nTransfers++;
    } else if (u.kind === 'split') {
      const a = accByName.get(first.account);
      const total = u.rows.reduce((n, r) => n + r.amount, 0);
      if (total === 0 && u.rows.every((r) => r.amount === 0)) { zero++; continue; }
      const t = mkTxn(a, first, { amount: total, memo: '' });
      if (a.onBudget) { t.splits = u.rows.map((r) => ({ categoryId: catIdOf(r) || fallback(), amount: r.amount, memo: r.lineMemo })); nSplits++; }
      else t.memo = first.lineMemo;
      out.push(t);
    } else {
      if (first.amount === 0) { zero++; continue; }
      const a = accByName.get(first.account);
      const start = START_RE.test(first.payee);
      const t = mkTxn(a, first, start ? { payee: 'Startsaldo', kind: 'start' } : {});
      if (a.onBudget) t.categoryId = start ? INCOME : (catIdOf(first) || fallback());
      if (first.transferTo) { orphanTransfers++; t.payee = first.payee; }
      out.push(t);
    }
  }
  if (orphanTransfers) pushWarn(warnings, `${orphanTransfers} Überweisungen haben im Export keine Gegenbuchung (oder das Gegenkonto wurde nicht übernommen) und werden als einzelne Buchung übernommen.`);
  if (zero) pushWarn(warnings, `${zero} Buchungen mit Betrag 0 wurden nicht übernommen.`);
  if (fallbackUses) pushWarn(warnings, `${fallbackUses} Buchungen hatten keine Kategorie und stehen in «Importiert → Nicht zugeordnet». Bitte später zuordnen.`);
  if (skippedAccounts) pushWarn(warnings, `${skippedAccounts} Konten wurden nicht übernommen.`);

  if (fresh) {
    const startDate = today;
    for (const a of s.accounts) {
      const amt = startBalance.get(a.id);
      if (amt) s.transactions.push({ id: uid(), accountId: a.id, date: startDate, payee: 'Startsaldo', categoryId: a.onBudget ? INCOME : null, memo: 'Übernommen aus YNAB', amount: amt, splits: null, transferAccountId: null, transferTxnId: null, kind: 'start' });
    }
  }
  for (const t of out) s.transactions.push(t);

  // Zuweisungen
  const catOfPlan = (r) => (isInflow(r.group, r.cat) ? null : getCat(r.group, r.cat));
  const setA = (month, c, v) => { if (!v) return; (s.budgets[month] ||= {})[c.id] = v; };
  let planMonthUsed = M;
  if (fresh) {
    let startMonth = prep.planMonths.includes(M) ? M : [...prep.planMonths].reverse().find((m) => m < M);
    if (startMonth !== M) {
      pushWarn(warnings, startMonth ? `Der Monat ${M} fehlt in der Plan-Datei. Als Startwerte dienen die Beträge aus ${startMonth}.` : `Die Plan-Datei enthält keinen Monat bis ${M}. Es werden keine Startwerte für die Kategorien gesetzt.`);
    }
    planMonthUsed = startMonth;
    for (const r of prep.planRows) {
      const c = catOfPlan(r); if (!c) continue;
      if (r.month === startMonth) setA(M, c, r.available);
      else if (r.month > M) setA(r.month, c, r.budgeted);
    }
  } else {
    for (const r of prep.planRows) { const c = catOfPlan(r); if (c) setA(r.month, c, r.budgeted); }
  }

  // Bericht und Kontrolle
  const view = monthView(s, M);
  const ynabAvail = new Map();
  for (const r of prep.planRows) { if (r.month === (planMonthUsed || M) && !isInflow(r.group, r.cat)) ynabAvail.set(getCat(r.group, r.cat).id, r.available); }
  const deviations = [];
  for (const c of s.categories) {
    const ours = view.available[c.id] || 0, theirs = ynabAvail.get(c.id) || 0;
    if (ours !== theirs) deviations.push({ category: c.name, group: s.groups.find((g) => g.id === c.groupId).name, ours, ynab: theirs });
  }
  const report = {
    mode, month: M,
    counts: { accounts: s.accounts.length, groups: s.groups.length, categories: s.categories.length, hiddenCategories: s.categories.filter((c) => c.hidden).length,
      transactions: s.transactions.length, transfers: nTransfers, splits: nSplits, folded, assignmentMonths: Object.keys(s.budgets).length },
    accounts: s.accounts.map((a) => ({ name: a.name, type: a.type, onBudget: a.onBudget, balance: accountBalance(s, a.id), ynab: ynabBalance.get(a.id) })),
    toAssign: view.toAssign, deviations, warnings, dateInfo: prep.dateInfo, firstDate: prep.firstDate, lastDate: prep.lastDate
  };
  return { state: s, report };
}

// ---------------------------------------------------------------- Geplante Buchungen aus der YNAB-API (JSON)
const API_FREQ = {
  never: 'once', daily: 'daily', weekly: 'weekly', everyotherweek: 'every2weeks', every4weeks: 'every4weeks', monthly: 'monthly',
  everyothermonth: 'every2months', every3months: 'every3months', every4months: 'every4months', twiceayear: 'every6months',
  yearly: 'yearly', everyotheryear: 'every2years'
};

/**
 * Liest JSON im Format der YNAB-API (scheduled_transactions: date_first, date_next, frequency, amount in Milliunits,
 * payee_name, category_name, account_name, memo) und gibt {items, warnings} zurück. items sind bereit für addScheduled.
 */
export function parseYnabScheduled(text, s) {
  const warnings = [];
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('Die Datei ist kein gültiges JSON.'); }
  const list = Array.isArray(doc) ? doc : doc?.data?.scheduled_transactions || doc?.scheduled_transactions;
  if (!Array.isArray(list)) throw new Error('Im JSON wurden keine «scheduled_transactions» gefunden.');
  const lc = (x) => String(x || '').trim().toLowerCase();
  const items = [];
  list.forEach((t, i) => {
    const label = `«${t.payee_name || 'Ohne Empfänger'}» (${t.date_next || '?'})`;
    if (t.deleted) return;
    const account = s.accounts.find((a) => lc(a.name) === lc(t.account_name));
    if (!account) { warnings.push(`${label}: Konto «${t.account_name}» nicht gefunden, übersprungen.`); return; }
    const frequency = API_FREQ[lc(t.frequency)];
    if (!frequency) { warnings.push(`${label}: Rhythmus «${t.frequency}» wird nicht unterstützt, übersprungen. Bitte von Hand erfassen (z. B. «zweimal im Monat» als zwei Termine).`); return; }
    const nextDate = String(t.date_next || t.date_first || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || addDays(nextDate, 0) !== nextDate) { warnings.push(`${label}: ungültiges Datum, übersprungen.`); return; }
    if (!Number.isInteger(t.amount)) { warnings.push(`${label}: ungültiger Betrag, übersprungen.`); return; }
    const amount = Math.sign(t.amount) * Math.round(Math.abs(t.amount) / 10);
    if (t.amount % 10 !== 0) warnings.push(`${label}: Betrag auf Rappen gerundet.`);
    if (amount === 0) { warnings.push(`${label}: Betrag 0, übersprungen.`); return; }
    const item = { accountId: account.id, toAccountId: null, payee: t.payee_name || '', categoryId: null, memo: t.memo || '', amount, frequency, nextDate };
    const tr = TRANSFER_RE.exec(t.payee_name || '');
    if (tr) {
      const to = s.accounts.find((a) => lc(a.name) === lc(tr[1]));
      if (to) { item.toAccountId = to.id; item.payee = ''; } else warnings.push(`${label}: Zielkonto «${tr[1]}» nicht gefunden, als normale Buchung übernommen.`);
    }
    const toAcc = item.toAccountId ? s.accounts.find((a) => a.id === item.toAccountId) : null;
    if (toAcc ? toAcc.onBudget !== account.onBudget : account.onBudget) {         // hier braucht die Buchung eine Kategorie
      const cname = String(t.category_name || '').trim();
      if (cname && INFLOW_RE.test(cname)) item.categoryId = INCOME;
      else {
        const c = cname && (s.categories.find((x) => lc(x.name) === lc(cname) && !x.hidden) || s.categories.find((x) => lc(x.name) === lc(cname)));
        if (c) item.categoryId = c.id;
        else warnings.push(`${label}: ${cname ? `Kategorie «${cname}» nicht gefunden` : 'keine Kategorie' + (t.subtransactions?.length ? ' (ein Split wird nicht übernommen)' : '')}. Beim Verbuchen bitte eine wählen.`);
      }
    }
    items.push(item);
  });
  return { items, warnings };
}

/** Übernimmt die gelesenen Vorlagen (unvollständige, z. B. ohne Kategorie, sind erlaubt und werden beim Verbuchen ergänzt). */
export function importScheduled(s, items) {
  for (const it of items) addScheduled(s, it, { allowIncomplete: true });
  return items.length;
}
