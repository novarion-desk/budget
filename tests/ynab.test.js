// YNAB-Import: Dateien lesen (Trennzeichen, Zeichensatz, Zahlen, Daten), Neustart und ganze Historie, Überweisungen, Splits,
// Kontrolle gegen YNAB, geplante Buchungen aus dem API-JSON. Alle Beispieldateien sind selbst erzeugt. Ausführen: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeText, detectDelimiter, parseDelimited, parseTable, parseMoney, detectDateFormat, parseDateWith, parseMonthValue,
  readExportFile, prepareImport, accountConfig, buildImport, parseYnabScheduled, importScheduled
} from '../js/ynab.js';
import { monthView, accountBalance, budgetAccountsTotal, validateDocument, migrate, computeBudget, INCOME } from '../js/model.js';
import { addScheduled } from '../js/scheduled.js';

const TODAY = '2026-12-10';

// ---- Beispieldaten (Beträge in Franken, wie im Export)
const REG = [
  // date, account, payee, group, category, memo, out, in
  ['2026-10-01', 'Privat', 'Starting Balance', '', 'Inflow: Ready to Assign', '', 0, 5000],
  ['2026-10-01', 'Sparkonto', 'Starting Balance', '', 'Inflow: Ready to Assign', '', 0, 10000],
  ['2026-10-01', 'Bargeld', 'Starting Balance', '', 'Inflow: Ready to Assign', '', 0, 200],
  ['2026-10-01', 'Depot', 'Starting Balance', '', '', '', 0, 20000],
  ['2026-10-25', 'Privat', 'Arbeitgeber AG', '', 'Inflow: Ready to Assign', '', 0, 6200],
  ['2026-10-01', 'Privat', 'Vermieter', 'Wohnen', 'Miete', 'Oktober', 1500, 0],
  ['2026-10-06', 'Privat', 'Migros', 'Essen', 'Lebensmittel', '', 84.2, 0],
  ['2026-10-08', 'Privat', 'SBB', 'Mobilität', 'ÖV / Auto', 'Monatsabo, "Zone 110"', 46, 0],
  ['2026-10-10', 'Privat', 'Transfer : Sparkonto', '', '', '', 300, 0],
  ['2026-10-10', 'Sparkonto', 'Transfer : Privat', '', '', '', 0, 300],
  ['2026-10-14', 'Privat', 'Transfer : Depot', 'Grosse Ausgaben', 'Ferien', '', 500, 0],
  ['2026-10-14', 'Depot', 'Transfer : Privat', '', '', '', 0, 500],
  ['2026-10-20', 'Privat', 'Kino & Bar', 'Freizeit', 'Kino', '', 230, 0],
  ['2026-11-25', 'Privat', 'Arbeitgeber AG', '', 'Inflow: Ready to Assign', '', 0, 6200],
  ['2026-11-01', 'Privat', 'Vermieter', 'Wohnen', 'Miete', 'November', 1500, 0],
  ['2026-11-12', 'Privat', 'Coop', 'Essen', 'Lebensmittel', 'Split (1/2) Einkauf', 94, 0],
  ['2026-11-12', 'Privat', 'Coop', 'Freizeit', 'Kino', 'Split (2/2) Kinogutschein', 30, 0],
  ['2026-12-01', 'Privat', 'Arbeitgeber AG', '', 'Inflow: Ready to Assign', '', 0, 6200],
  ['2026-12-01', 'Privat', 'Vermieter', 'Wohnen', 'Miete', 'Dezember', 1500, 0],
  ['2026-12-05', 'Privat', 'Migros', 'Essen', 'Lebensmittel', '', 55.55, 0],
  ['2027-01-01', 'Privat', 'Vermieter', 'Wohnen', 'Miete', 'Januar (vorerfasst)', 1500, 0]
];
// month, group, category, budgeted, activity, available (YNAB setzt ein Minus am Monatsende auf 0 zurück)
const PLAN = [
  ['2026-10', 'Wohnen', 'Miete', 1500, -1500, 0], ['2026-10', 'Essen', 'Lebensmittel', 600, -84.2, 515.8], ['2026-10', 'Freizeit', 'Kino', 100, -230, -130],
  ['2026-10', 'Mobilität', 'ÖV / Auto', 120, -46, 74], ['2026-10', 'Grosse Ausgaben', 'Ferien', 500, -500, 0],
  ['2026-11', 'Wohnen', 'Miete', 1500, -1500, 0], ['2026-11', 'Essen', 'Lebensmittel', 600, -94, 1021.8], ['2026-11', 'Freizeit', 'Kino', 100, -30, 70],
  ['2026-11', 'Mobilität', 'ÖV / Auto', 120, 0, 194], ['2026-11', 'Grosse Ausgaben', 'Ferien', 0, 0, 0],
  ['2026-12', 'Wohnen', 'Miete', 1500, -1500, 0], ['2026-12', 'Essen', 'Lebensmittel', 600, -55.55, 1566.25], ['2026-12', 'Freizeit', 'Kino', 100, 0, 170],
  ['2026-12', 'Mobilität', 'ÖV / Auto', 120, 0, 314], ['2026-12', 'Grosse Ausgaben', 'Ferien', 0, 0, 0], ['2026-12', 'Hidden Categories', 'Altlast', 0, 0, 0],
  ['2027-01', 'Wohnen', 'Miete', 1500, -1500, 0]
];
const DEC_AVAIL_SUM = 156625 + 17000 + 31400;     // Rappen: Lebensmittel + Kino + ÖV (Miete, Ferien = 0)

const MONTHS_DE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** Dateien als Text erzeugen. opts: sep, dec (Dezimalzeichen), date ('iso' | 'dmy' | 'mdy'), month ('iso' | 'de' | 'en'), quoteAll */
function files(opts = {}) {
  const { sep = ',', dec = '.', date = 'iso', month = 'iso', quoteAll = false } = opts;
  const q = (v) => { v = String(v); return quoteAll || /[",;\n\t]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const num = (n) => (n === 0 ? '' : n.toFixed(2).replace('.', dec));
  const num0 = (n) => n.toFixed(2).replace('.', dec);
  const d = (iso) => { const [y, m, dd] = iso.split('-'); return date === 'dmy' ? `${dd}/${m}/${y}` : date === 'dot' ? `${dd}.${m}.${y}` : date === 'mdy' ? `${m}/${dd}/${y}` : iso; };
  const mo = (ym) => { const [y, m] = ym.split('-'); return month === 'de' ? `${MONTHS_DE[+m - 1]} ${y}` : month === 'en' ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${y}` : ym; };
  const line = (cells) => cells.map(q).join(sep);
  const register = [line(['Account', 'Flag', 'Date', 'Payee', 'Category Group/Category', 'Category Group', 'Category', 'Memo', 'Outflow', 'Inflow', 'Cleared']),
    ...REG.map(([dt, acc, payee, g, c, memo, out, inn]) => line([acc, '', d(dt), payee, g && c ? `${g}: ${c}` : c, g, c, memo, num(out), num(inn), 'Cleared']))].join('\r\n') + '\r\n';
  const plan = [line(['Month', 'Category Group/Category', 'Category Group', 'Category', 'Budgeted', 'Activity', 'Available']),
    ...PLAN.map(([m, g, c, b, a, av]) => line([mo(m), `${g}: ${c}`, g, c, num0(b), num0(a), num0(av)]))].join('\n') + '\n';
  return { register, plan };
}
const read = (txt, name = 'x.csv') => readExportFile(name, new TextEncoder().encode(txt));
function prep(opts, importOpts) { const f = files(opts); return prepareImport({ register: read(f.register), plan: read(f.plan) }, importOpts); }
function run(mode, opts, importOpts) { const p = prep(opts, importOpts); return { p, ...buildImport(p, { mode, today: TODAY, accounts: accountConfig(p, mode, TODAY) }) }; }
const acc = (s, n) => s.accounts.find((a) => a.name === n);
const cat = (s, n) => s.categories.find((c) => c.name === n);

// ---------------------------------------------------------------- Lesen
test('Betrag lesen: Apostroph, Punkt, Komma, Währung, Klammern', () => {
  assert.equal(parseMoney("1'234.50"), 123450);
  assert.equal(parseMoney('1,234.50'), 123450);
  assert.equal(parseMoney('1.234,50'), 123450);
  assert.equal(parseMoney('12,5'), 1250);
  assert.equal(parseMoney('CHF 12.50'), 1250);
  assert.equal(parseMoney('12.50 CHF'), 1250);
  assert.equal(parseMoney('1,234'), 123400);
  assert.equal(parseMoney('1.234.567,89'), 123456789);
  assert.equal(parseMoney('-12.5'), -1250);
  assert.equal(parseMoney('−12.50'), -1250);
  assert.equal(parseMoney('(5.00)'), -500);
  assert.equal(parseMoney('5.-'), 500);
  assert.equal(parseMoney('12.500'), 1250000, 'drei Ziffern nach einem einzelnen Punkt = Tausendertrenner');
  assert.equal(parseMoney('12.50000'), 1250, 'überzählige Nullen sind harmlos');
  assert.equal(parseMoney('12.505'), 1250500, 'drei Ziffern nach einem einzelnen Punkt: Tausendertrenner');
  assert.equal(parseMoney('12,501234'), null, 'Rappenbruchteile werden nicht still gerundet');
  assert.equal(parseMoney(''), 0);
  assert.equal(parseMoney(undefined), 0);
  assert.equal(parseMoney('abc'), null);
});

test('CSV lesen: Trennzeichen, Anführungszeichen, Zeilenumbruch im Feld, Windows-Zeilenenden', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(detectDelimiter('"a;b",c,d\n'), ',', 'Trennzeichen in Anführungszeichen zählen nicht');
  const rows = parseDelimited('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n\r\n1,,3');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'line1\nline2'], ['1', '', '3']]);
  const t = parseTable('﻿Account;DATE ; Outflow\nPrivat;2026-01-01;5');
  assert.deepEqual(t.headers, ['account', 'date', 'outflow']);
  assert.equal(t.rows[0].account, 'Privat');
});

test('Datum und Monat lesen: Format erkennen, Fallback bei Mehrdeutigkeit', () => {
  assert.deepEqual(detectDateFormat(['2026-01-31', '2026-02-01']), { format: 'ymd', ambiguous: false });
  assert.equal(detectDateFormat(['31/01/2026', '01/02/2026']).format, 'dmy');
  assert.equal(detectDateFormat(['01/31/2026', '02/01/2026']).format, 'mdy');
  assert.equal(detectDateFormat(['05.03.2026']).ambiguous, true);
  assert.equal(detectDateFormat(['31/01/2026', '01/31/2026']).inconsistent, true);
  assert.equal(parseDateWith('05/03/2026', 'dmy'), '2026-03-05');
  assert.equal(parseDateWith('05/03/2026', 'mdy'), '2026-05-03');
  assert.equal(parseDateWith('5.3.26', 'dmy'), '2026-03-05');
  assert.equal(parseDateWith('31.02.2026', 'dmy'), null);
  assert.equal(parseDateWith('2026-02-28', 'dmy'), '2026-02-28');
  assert.equal(parseMonthValue('2026-03'), '2026-03');
  assert.equal(parseMonthValue('2026-03-01'), '2026-03');
  assert.equal(parseMonthValue('Mar 2026'), '2026-03');
  assert.equal(parseMonthValue('March 2026'), '2026-03');
  assert.equal(parseMonthValue('März 2026'), '2026-03');
  assert.equal(parseMonthValue('Dez. 2026'), '2026-12');
  assert.equal(parseMonthValue('Okt 26'), '2026-10');
  assert.equal(parseMonthValue('03/2026'), '2026-03');
  assert.equal(parseMonthValue('01/12/2026', 'dmy'), '2026-12');
  assert.equal(parseMonthValue('Quatsch'), null);
});

test('Zeichensatz: UTF-8, Windows-1252 und UTF-16 werden erkannt', () => {
  assert.deepEqual(decodeText(new TextEncoder().encode('Mobilität')), { text: 'Mobilität', encoding: 'UTF-8' });
  assert.deepEqual(decodeText(Buffer.from('Mobilität ÖV', 'latin1')), { text: 'Mobilität ÖV', encoding: 'Windows-1252' });
  assert.deepEqual(decodeText(Buffer.from('﻿ÖV', 'utf16le')), { text: 'ÖV', encoding: 'UTF-16' });
  assert.equal(decodeText(Buffer.from('﻿ÖV', 'utf8')).text, 'ÖV', 'BOM wird entfernt');
});

test('Dateien erkennen und Fehler melden', () => {
  const f = files();
  assert.equal(read(f.register).kind, 'register');
  assert.equal(read(f.plan).kind, 'plan');
  assert.equal(read('Foo,Bar\n1,2').kind, null);
  assert.throws(() => prepareImport({ register: read(f.register) }), /Plan-Datei fehlt/);
  assert.throws(() => prepareImport({ plan: read(f.plan) }), /Register-Datei fehlt/);
  assert.throws(() => prepareImport({ register: read(f.plan), plan: read(f.register) }), /fehlt/, 'vertauscht');
  const unknownCols = f.register.replace('Cleared', 'Irgendwas').replace('Flag', 'Markierung');
  assert.equal(read(unknownCols).kind, 'register', 'unbekannte Spalten werden ignoriert');
});

// ---------------------------------------------------------------- Aufbau
test('Vorbereitung: Konten, Vorschläge für Typ und «im Budget», Datumsbereich', () => {
  const p = prep();
  assert.deepEqual(p.accounts.map((a) => [a.name, a.type, a.onBudget]), [['Privat', 'checking', true], ['Sparkonto', 'savings', true], ['Bargeld', 'cash', true], ['Depot', 'checking', false]]);
  assert.equal(p.firstDate, '2026-10-01'); assert.equal(p.lastDate, '2027-01-01');
  assert.equal(p.rows.length, REG.length); assert.equal(p.dateInfo.format, 'ymd');
  assert.equal(p.rows.find((r) => r.payee === 'SBB').memo, 'Monatsabo, "Zone 110"');
  assert.equal(p.accounts.find((a) => a.name === 'Privat').balance, 1776025 - 150000, 'Saldo inkl. vorerfasster Januar-Miete');
});

test('Ganze Historie: Buchungen, Überweisungen (je Paar einmal), Split, Zuweisungen', () => {
  const { state: s, report: r } = run('full');
  assert.equal(r.counts.accounts, 4);
  assert.equal(r.counts.transactions, 20);
  assert.equal(r.counts.transfers, 2); assert.equal(r.counts.splits, 1);
  // Überweisung Privat -> Sparkonto: zwei verknüpfte Buchungen, ohne Kategorie
  const t = s.transactions.find((x) => x.accountId === acc(s, 'Privat').id && x.payee === 'Überweisung: Sparkonto');
  const o = s.transactions.find((x) => x.id === t.transferTxnId);
  assert.equal(t.amount, -30000); assert.equal(o.amount, 30000); assert.equal(o.transferTxnId, t.id); assert.equal(t.categoryId, null); assert.equal(o.accountId, acc(s, 'Sparkonto').id);
  // Überweisung ins Depot (ausserhalb): die Budget-Seite trägt die Kategorie Ferien
  const d = s.transactions.find((x) => x.payee === 'Überweisung: Depot');
  assert.equal(d.categoryId, cat(s, 'Ferien').id);
  assert.equal(s.transactions.find((x) => x.id === d.transferTxnId).categoryId, null);
  // Split
  const sp = s.transactions.find((x) => x.splits);
  assert.equal(sp.amount, -12400); assert.equal(sp.payee, 'Coop'); assert.equal(sp.categoryId, null);
  assert.deepEqual(sp.splits.map((p) => [p.categoryId === cat(s, 'Lebensmittel').id, p.amount, p.memo]), [[true, -9400, 'Einkauf'], [false, -3000, 'Kinogutschein']]);
  // Startsalden, Einnahmen, Salden
  assert.equal(s.transactions.filter((x) => x.kind === 'start').length, 4);
  assert.ok(s.transactions.filter((x) => x.kind === 'start' && x.accountId !== acc(s, 'Depot').id).every((x) => x.categoryId === INCOME));
  assert.equal(accountBalance(s, acc(s, 'Privat').id), 1776025 - 150000);
  assert.equal(accountBalance(s, acc(s, 'Depot').id), 2050000);
  assert.equal(acc(s, 'Depot').onBudget, false);
  // Zuweisungen je Monat
  assert.equal(s.budgets['2026-10'][cat(s, 'Miete').id], 150000);
  assert.equal(s.budgets['2026-11'][cat(s, 'Kino').id], 10000);
  assert.equal(s.budgets['2027-01'][cat(s, 'Miete').id], 150000);
  assert.equal(s.budgets['2026-11'][cat(s, 'Ferien').id], undefined, 'Nullen werden nicht gespeichert');
  // ausgeblendete Gruppe
  assert.equal(cat(s, 'Altlast').hidden, true); assert.equal(s.groups.find((g) => g.name === 'Hidden Categories').hidden, true);
  assert.equal(r.counts.hiddenCategories, 1);
});

test('Ganze Historie: Kontrolle zeigt, wo die Überzogen-Regel von YNAB abweicht', () => {
  const { state: s, report: r } = run('full');
  assert.deepEqual(r.accounts.map((a) => a.balance === a.ynab), [true, true, true, true], 'Salden stimmen mit dem Register überein');
  // YNAB setzt das Minus im Oktober (-130) auf 0 zurück, die App nimmt es mit: Dezember Kino 40.00 statt 170.00
  assert.deepEqual(r.deviations, [{ category: 'Kino', group: 'Freizeit', ours: 4000, ynab: 17000 }]);
  assert.equal(monthView(s, '2026-12').available[cat(s, 'Kino').id], 4000);
  assert.equal(monthView(s, '2026-10').available[cat(s, 'Kino').id], -13000);
  assert.equal(monthView(s, '2026-12').available[cat(s, 'Lebensmittel').id], 156625);
  // Schlüssel-Invariante: Konten (inkl. vorerfasster Januar-Buchung) = Zu verteilen + Verfügbar
  const v = monthView(s, '2027-01');
  assert.equal(budgetAccountsTotal(s), v.toAssign + Object.values(v.available).reduce((a, b) => a + b, 0));
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: s }), null);
});

test('Neustart ab diesem Monat: Startsalden und Verfügbar als Startwerte, keine alten Buchungen', () => {
  const { state: s, report: r } = run('fresh');
  // Startsaldo je Konto (Saldo bis Ende Dezember), dazu nur die vorerfasste Januar-Buchung
  assert.equal(r.counts.transactions, 5);
  const start = (n) => s.transactions.find((x) => x.kind === 'start' && x.accountId === acc(s, n).id);
  assert.equal(start('Privat').amount, 1776025); assert.equal(start('Privat').date, TODAY); assert.equal(start('Privat').categoryId, INCOME);
  assert.equal(start('Sparkonto').amount, 1030000); assert.equal(start('Bargeld').amount, 20000);
  assert.equal(start('Depot').amount, 2050000); assert.equal(start('Depot').categoryId, null, 'ausserhalb des Budgets: keine Einnahme');
  assert.deepEqual(s.transactions.filter((x) => x.kind !== 'start').map((x) => [x.date, x.payee, x.amount]), [['2027-01-01', 'Vermieter', -150000]]);
  assert.equal(accountBalance(s, acc(s, 'Privat').id), 1776025 - 150000, 'wie im YNAB-Register');
  assert.equal(r.counts.folded, REG.length - 1 - 0, 'alle Zeilen bis Dezember sind im Startsaldo aufgegangen');
  // Verfügbar im aktuellen Monat = YNAB-Wert (auch das Minus würde übernommen)
  const v = monthView(s, '2026-12');
  assert.equal(v.available[cat(s, 'Lebensmittel').id], 156625);
  assert.equal(v.available[cat(s, 'Kino').id], 17000);
  assert.equal(v.available[cat(s, 'ÖV / Auto').id], 31400);
  assert.equal(v.toAssign, 1776025 + 1030000 + 20000 - DEC_AVAIL_SUM, 'Zu verteilen = Geld auf Budget-Konten minus Verfügbar');
  assert.equal(v.assignedLater, 150000, 'Zuweisung für Januar bleibt erhalten');
  assert.deepEqual(r.deviations, []);
  assert.equal(r.toAssign, v.toAssign);
  // Zuweisungen früherer Monate gibt es nicht
  assert.deepEqual(Object.keys(s.budgets).sort(), ['2026-12', '2027-01']);
  const jan = monthView(s, '2027-01');
  assert.equal(jan.available[cat(s, 'Miete').id], 0);
  assert.equal(budgetAccountsTotal(s), jan.toAssign + Object.values(jan.available).reduce((a, b) => a + b, 0));
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: s }), null);
});

test('Neustart: Konten mit Saldo 0 und ohne spätere Buchungen werden standardmässig nicht übernommen', () => {
  const f = files();
  const reg = f.register + 'Altes Konto,,2026-10-01,Starting Balance,Inflow: Ready to Assign,,,,,100.00,Cleared\r\nAltes Konto,,2026-10-05,Kiosk,Essen: Lebensmittel,Essen: Lebensmittel,Lebensmittel,,100.00,,Cleared\r\n';
  const p = prepareImport({ register: read(reg), plan: read(f.plan) });
  const cfg = accountConfig(p, 'fresh', TODAY);
  assert.equal(cfg.find((a) => a.name === 'Altes Konto').include, false);
  assert.equal(accountConfig(p, 'full', TODAY).find((a) => a.name === 'Altes Konto').include, true);
  const { state } = buildImport(p, { mode: 'fresh', today: TODAY, accounts: cfg });
  assert.equal(state.accounts.length, 4);
});

test('Kontoeinstellungen der Oberfläche gelten: Typ, im Budget, ausgeschlossene Konten', () => {
  const p = prep();
  const cfg = accountConfig(p, 'full', TODAY).map((a) => (a.name === 'Depot' ? { ...a, type: 'savings' } : a.name === 'Bargeld' ? { ...a, include: false } : a));
  const { state: s, report: r } = buildImport(p, { mode: 'full', today: TODAY, accounts: cfg });
  assert.equal(acc(s, 'Depot').type, 'savings'); assert.equal(acc(s, 'Bargeld'), undefined);
  assert.ok(r.warnings.some((w) => /1 Konten wurden nicht übernommen/.test(w)));
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: s }), null);
  // Depot als «im Budget»: die Überweisung ins Depot braucht dann keine Kategorie mehr
  const cfg2 = accountConfig(p, 'full', TODAY).map((a) => (a.name === 'Depot' ? { ...a, onBudget: true } : a));
  const { state: s2 } = buildImport(p, { mode: 'full', today: TODAY, accounts: cfg2 });
  assert.equal(s2.transactions.find((x) => x.payee === 'Überweisung: Depot').categoryId, null);
});

test('Andere Formate geben dasselbe Ergebnis: Semikolon, Dezimalkomma, TT.MM.JJJJ, deutsche Monate, Windows-1252', () => {
  const ref = run('full').report;
  for (const opts of [{ sep: ';', dec: ',', date: 'dot', month: 'de' }, { sep: '\t', date: 'dmy', month: 'en' }, { quoteAll: true, date: 'mdy', month: 'iso' }]) {
    const f = files(opts);
    const p = prepareImport({ register: read(f.register), plan: read(f.plan) });
    const { report: r } = buildImport(p, { mode: 'full', today: TODAY, accounts: accountConfig(p, 'full', TODAY) });
    assert.deepEqual(r.counts, ref.counts, JSON.stringify(opts));
    assert.deepEqual(r.deviations, ref.deviations, JSON.stringify(opts));
    assert.deepEqual(r.accounts.map((a) => a.balance), ref.accounts.map((a) => a.balance), JSON.stringify(opts));
  }
  const f = files({ sep: ';', dec: ',', date: 'dot', month: 'de' });
  const l1 = (t) => readExportFile('x.csv', Buffer.from(t, 'latin1'));
  const p = prepareImport({ register: l1(f.register), plan: l1(f.plan) });
  assert.equal(p.encodings.register, 'Windows-1252');
  assert.ok(p.rows.some((r) => r.cat === 'ÖV / Auto' && r.group === 'Mobilität'));
  assert.equal(p.dateInfo.format, 'dmy');
});

test('Datumsformat von Hand wählen, wenn es nicht eindeutig ist', () => {
  const reg = 'Account,Date,Payee,Category Group,Category,Memo,Outflow,Inflow\nPrivat,03/04/2026,X,,,,0,10.00\n';
  const plan = 'Month,Category Group,Category,Budgeted,Activity,Available\n2026-04,Essen,Essen,0,0,0\n';
  const auto = prepareImport({ register: read(reg), plan: read(plan) });
  assert.equal(auto.dateInfo.ambiguous, true); assert.equal(auto.rows[0].date, '2026-04-03');
  assert.ok(auto.warnings.some((w) => /nicht eindeutig/.test(w)));
  const mdy = prepareImport({ register: read(reg), plan: read(plan) }, { dateFormat: 'mdy' });
  assert.equal(mdy.rows[0].date, '2026-03-04'); assert.equal(mdy.dateInfo.ambiguous, false);
});

test('Sonderfälle: unvollständiger Split, Überweisung ohne Gegenbuchung, Betrag 0, fehlende Kategorie, ungültige Zeilen', () => {
  const head = 'Account,Date,Payee,Category Group,Category,Memo,Outflow,Inflow\n';
  const reg = head + [
    'Privat,2026-12-01,Start,,Inflow: Ready to Assign,,,1000.00',
    'Privat,2026-12-02,Coop,Essen,Lebensmittel,Split (1/3) a,10.00,',            // unvollständig: 2 von 3 Zeilen
    'Privat,2026-12-02,Coop,Freizeit,Kino,Split (2/3) b,5.00,',
    'Privat,2026-12-03,Transfer : Weg,,,,20.00,',                                // Gegenkonto nicht im Export
    'Privat,2026-12-04,Nichts,Essen,Lebensmittel,,0,0',                          // Betrag 0
    'Privat,2026-12-05,Unklar,,,,7.00,',                                         // keine Kategorie
    'Privat,32.13.2026,Kaputt,Essen,Lebensmittel,,1.00,',                        // ungültiges Datum
    'Privat,2026-12-06,Kaputt,Essen,Lebensmittel,,abc,'                          // ungültiger Betrag
  ].join('\n') + '\n';
  const plan = 'Month,Category Group,Category,Budgeted,Activity,Available\n2026-12,Essen,Lebensmittel,0,0,0\n2026-12,Freizeit,Kino,0,0,0\n';
  const p = prepareImport({ register: read(reg), plan: read(plan) });
  const { state: s, report: r } = buildImport(p, { mode: 'full', today: TODAY });
  assert.equal(p.rows.length, 6, 'zwei ungültige Zeilen übersprungen');
  assert.ok(r.warnings.some((w) => /ungültiges Datum/.test(w)));
  assert.ok(r.warnings.some((w) => /2 Split-Zeilen waren unvollständig/.test(w)));
  assert.ok(r.warnings.some((w) => /1 Überweisungen haben im Export keine Gegenbuchung/.test(w)));
  assert.ok(r.warnings.some((w) => /1 Buchungen mit Betrag 0/.test(w)));
  assert.ok(r.warnings.some((w) => /2 Buchungen hatten keine Kategorie/.test(w)));
  assert.equal(s.transactions.length, 6 - 1, 'ohne die Null-Buchung');
  const fb = s.categories.find((c) => c.name === 'Nicht zugeordnet');
  assert.ok(fb && s.groups.find((g) => g.id === fb.groupId).name === 'Importiert');
  assert.equal(s.transactions.find((t) => t.payee === 'Unklar').categoryId, fb.id);
  assert.equal(s.transactions.find((t) => t.payee === 'Transfer : Weg').categoryId, fb.id);
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: s }), null);
  assert.equal(accountBalance(s, s.accounts[0].id), 100000 - 1000 - 500 - 2000 - 700);
});

test('Import-Ergebnis überlebt Speichern und Laden (migrate) unverändert', () => {
  const { state: s } = run('full');
  const again = migrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(computeBudget(again, '2027-01').months, computeBudget(s, '2027-01').months);
});

// ---------------------------------------------------------------- Geplante Buchungen aus der YNAB-API
test('Geplante Buchungen aus API-JSON: Milliunits, Rhythmus, Konto, Kategorie, Überweisung, Warnungen', () => {
  const { state: s } = run('full');
  const json = JSON.stringify({ data: { scheduled_transactions: [
    { date_first: '2026-01-01', date_next: '2026-12-31', frequency: 'monthly', amount: -1500000, payee_name: 'Vermieter', category_name: 'Miete', account_name: 'Privat', memo: 'Miete', deleted: false },
    { date_first: '2026-05-01', date_next: '2027-05-01', frequency: 'yearly', amount: -123450, payee_name: 'Serafe', category_name: 'Kino', account_name: 'privat' },
    { date_first: '2026-01-26', date_next: '2026-12-26', frequency: 'everyOtherMonth', amount: -300000, payee_name: 'Transfer : Sparkonto', category_name: null, account_name: 'Privat' },
    { date_first: '2026-01-26', date_next: '2027-02-01', frequency: 'never', amount: 250000, payee_name: 'Rückerstattung', category_name: 'Inflow: Ready to Assign', account_name: 'Privat' },
    { date_next: '2026-12-15', frequency: 'twiceAMonth', amount: -1000, payee_name: 'Zweimal', category_name: 'Miete', account_name: 'Privat' },
    { date_next: '2026-12-15', frequency: 'monthly', amount: -1000, payee_name: 'Weg', category_name: 'Miete', account_name: 'Gibtsnicht' },
    { date_next: '2026-12-15', frequency: 'monthly', amount: -1005, payee_name: 'Rundung', category_name: 'Unbekannt', account_name: 'Privat' },
    { date_next: '2026-12-15', frequency: 'monthly', amount: -1000, payee_name: 'Gelöscht', category_name: 'Miete', account_name: 'Privat', deleted: true },
    { date_next: '2026-02-30', frequency: 'monthly', amount: -1000, payee_name: 'Datum', category_name: 'Miete', account_name: 'Privat' }
  ] } });
  const { items, warnings } = parseYnabScheduled(json, s);
  assert.equal(items.length, 5);
  assert.deepEqual([items[0].amount, items[0].frequency, items[0].categoryId === cat(s, 'Miete').id, items[0].nextDate], [-150000, 'monthly', true, '2026-12-31']);
  assert.equal(items[1].amount, -12345); assert.equal(items[1].accountId, acc(s, 'Privat').id, 'Kontoname ohne Beachtung der Gross-/Kleinschreibung');
  assert.equal(items[2].toAccountId, acc(s, 'Sparkonto').id); assert.equal(items[2].frequency, 'every2months'); assert.equal(items[2].payee, '');
  assert.equal(items[3].categoryId, INCOME); assert.equal(items[3].frequency, 'once');
  assert.equal(items[4].categoryId, null); assert.equal(items[4].amount, -101, 'auf Rappen gerundet');
  assert.ok(warnings.some((w) => /twiceAMonth/.test(w)));
  assert.ok(warnings.some((w) => /Gibtsnicht/.test(w)));
  assert.ok(warnings.some((w) => /Kategorie «Unbekannt» nicht gefunden/.test(w)));
  assert.ok(warnings.some((w) => /gerundet/.test(w)));
  assert.ok(warnings.some((w) => /ungültiges Datum/.test(w)));
  assert.ok(!warnings.some((w) => /Gelöscht/.test(w)), 'gelöschte Einträge werden still ignoriert');
  assert.equal(importScheduled(s, items), 5);
  assert.equal(s.scheduled.length, 5);
  assert.equal(s.scheduled[0].anchorDay, 31);
  assert.equal(validateDocument({ app: 'budget', schema: 2, data: s }), null);
  assert.throws(() => parseYnabScheduled('{}', s), /scheduled_transactions/);
  assert.throws(() => parseYnabScheduled('kein json', s), /gültiges JSON/);
  assert.equal(parseYnabScheduled(JSON.stringify([{ date_next: '2026-12-31', frequency: 'weekly', amount: -5000, payee_name: 'X', category_name: 'Miete', account_name: 'Privat' }]), s).items.length, 1, 'auch eine blosse Liste');
});
