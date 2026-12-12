// KI-Import ohne Verbindung: Die App gibt einen Prompt zum Kopieren, du gibst ihn mit deinen Zahlen in eine KI deiner Wahl
// und fügst die JSON-Antwort wieder ein. Die Antwort wird streng geprüft; nichts wird gespeichert, bevor du bestätigst.
// Reine Funktionen (ohne DOM), damit sie testbar sind.
import { parseAmount } from './format.js';
import { ACCOUNT_TYPES, addAccount, addStartBalance, addGroup, addCategory, setAssigned, addTransaction, getAccount, mainAccount, accountBalance, getAssigned, correctBalance, INCOME, PAYCHECK } from './model.js';

const norm = (x) => String(x || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ART_TO_TYPE = { giro: 'checking', girokonto: 'checking', spar: 'savings', sparkonto: 'savings', bar: 'cash', bargeld: 'cash' };

/** Erstes JSON-Objekt/-Array aus einem Text holen (auch aus ```json-Blöcken oder mit Text drumherum). */
export function extractJson(text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Das Feld ist leer. Bitte die Antwort der KI einfügen.');
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1] : t;
  const i = body.search(/[{[]/);
  if (i < 0) throw new Error('Ich finde keine JSON-Daten in diesem Text. Bitte die ganze Antwort der KI einfügen.');
  const open = body[i], close = open === '{' ? '}' : ']';
  const j = body.lastIndexOf(close);
  if (j < i) throw new Error('Die JSON-Daten sind unvollständig (Klammer fehlt). Bitte die ganze Antwort einfügen.');
  try { return JSON.parse(body.slice(i, j + 1)); }
  catch (e) { throw new Error('Die JSON-Daten sind nicht lesbar: ' + e.message.slice(0, 80) + '. Bitte die KI bitten, gültiges JSON zu liefern.'); }
}

/** Zahl oder Text («1'450.50», «-23,40») in Rappen. null, wenn keine Zahl. */
export function toCents(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v === 'string' && v.trim()) { const c = parseAmount(v.replace(/CHF/i, '')); return c == null ? null : c; }
  return null;
}
function validDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(new Date(d + 'T00:00:00Z').getTime()) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d; }

// ------------------------------------------------------------------ Start-Budget
export function startPrompt() {
  return `Du hilfst, ein Haushaltsbuch (Schweiz, CHF) einzurichten. Unten schreibe ich meine Konten, Kategorien und Beträge frei hin. Mach daraus GENAU dieses JSON und gib NUR das JSON zurück (kein Text drumherum):
{
  "konten": [ { "name": "Privat", "art": "giro", "imBudget": true, "saldo": 2500.00 } ],
  "gruppen": [ { "name": "Wohnen", "kategorien": [ { "name": "Miete", "monat": 1450.00 } ] } ]
}
Regeln:
- art: «giro», «spar» oder «bar». Ein Aktiendepot ist kein Budget-Konto: art «giro» mit imBudget false und saldo = Gesamtwert.
- imBudget: true für Konten, deren Geld ich verplane; false für Depots, Säule 3a und ähnliches.
- saldo: aktueller Kontostand in CHF (Zahl, negativ möglich).
- gruppen: sinnvolle Gruppen (Wohnen, Versicherungen, Mobilität, Essen, Freizeit, Sparen …). kategorien: ein Eintrag pro Ausgabe.
- monat: Betrag in CHF, den ich pro Monat für diese Kategorie einplane (0, wenn unbekannt).
- Erfinde nichts. Fehlt eine Zahl, setze 0.

Meine Angaben:
`;
}

/** Antwort prüfen. Gibt {accounts, categories, warnings} zurück; jeder Eintrag hat key, name, … und exists (gibt es schon). */
export function parseStartImport(text, s, { today = '', month = '' } = {}) {
  const j = extractJson(text);
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Erwartet wird ein JSON-Objekt mit «konten» und «gruppen».');
  const warnings = [];
  const accounts = [], categories = [];
  const konten = j.konten ?? [], gruppen = j.gruppen ?? [];
  if (!Array.isArray(konten) || !Array.isArray(gruppen)) throw new Error('«konten» und «gruppen» müssen Listen sein.');
  if (!konten.length && !gruppen.length) throw new Error('Die Antwort enthält weder Konten noch Gruppen.');
  konten.forEach((k, i) => {
    const name = String(k?.name || '').trim();
    if (!name) { warnings.push(`Konto ${i + 1} hat keinen Namen und wird übersprungen.`); return; }
    const type = ART_TO_TYPE[norm(k.art)] || (ACCOUNT_TYPES[k.art] ? k.art : 'checking');
    const balance = k.saldo == null ? 0 : toCents(k.saldo);
    if (balance == null) { warnings.push(`Konto «${name}»: Saldo nicht lesbar, wird auf 0 gesetzt.`); }
    const ex = s.accounts.find((a) => norm(a.name) === norm(name));
    accounts.push({ key: 'a' + i, name, type, onBudget: k.imBudget !== false, balance: balance || 0, hasBalance: k.saldo != null && balance != null, exists: !!ex, existingId: ex ? ex.id : '', current: ex ? accountBalance(s, ex.id, today || undefined) : 0 });
  });
  gruppen.forEach((g, gi) => {
    const gname = String(g?.name || '').trim();
    if (!gname) { warnings.push(`Gruppe ${gi + 1} hat keinen Namen und wird übersprungen.`); return; }
    const cats = Array.isArray(g.kategorien) ? g.kategorien : [];
    cats.forEach((c, ci) => {
      const name = String(c?.name ?? c ?? '').trim();
      if (!name) return;
      const monthly = typeof c === 'object' && c.monat != null ? toCents(c.monat) : 0;
      if (monthly == null) warnings.push(`Kategorie «${name}»: Betrag nicht lesbar, wird auf 0 gesetzt.`);
      const ex = s.categories.find((x) => norm(x.name) === norm(name));
      categories.push({ key: `c${gi}_${ci}`, group: gname, name, monthly: Math.max(0, monthly || 0), hasMonthly: typeof c === 'object' && c.monat != null && monthly != null, exists: !!ex, existingId: ex ? ex.id : '', current: ex && month ? getAssigned(s, month, ex.id) : 0 });
    });
    if (!cats.length) categories.push({ key: `g${gi}`, group: gname, name: '', monthly: 0, exists: s.groups.some((x) => norm(x.name) === norm(gname)), onlyGroup: true });
  });
  return { accounts, categories, warnings };
}

/** Vorgabe pro Zeile: Neues wird angelegt, Bestehendes nur aktualisiert, wenn sich etwas ändert (Konten: nie ohne Auswahl). */
export function defaultMode(row, isAccount) {
  if (!row.exists) return 'new';
  if (isAccount) return 'skip';
  return row.hasMonthly && row.monthly !== row.current ? 'update' : 'skip';
}
/**
 * Übernehmen. modes: {key: 'new' | 'update' | 'skip'} (oder eine Liste von Schlüsseln: Neues anlegen, Bestehendes aktualisieren).
 * 'new' legt an (gibt es den Namen schon, wird nichts doppelt angelegt). 'update' ersetzt bei Konten den Kontostand (als Korrekturbuchung «Nicht erfasst», nur wenn ein Saldo genannt ist)
 * und bei Kategorien die Zuteilung des Monats. Gelöscht wird nie etwas.
 */
export function applyStartImport(s, prep, modes, { today, month }) {
  const m = Array.isArray(modes) ? Object.fromEntries(modes.map((k) => { const r = prep.accounts.find((x) => x.key === k) || prep.categories.find((x) => x.key === k); return [k, r && r.exists ? 'update' : 'new']; })) : modes;
  const made = { accounts: 0, categories: 0, groups: 0, assigned: 0, corrected: 0 };
  for (const a of prep.accounts) {
    const mode = m[a.key]; if (!mode || mode === 'skip') continue;
    const ex = s.accounts.find((x) => norm(x.name) === norm(a.name));
    if (ex) {
      if (mode === 'update' && a.hasBalance && accountBalance(s, ex.id, today) !== a.balance) { correctBalance(s, ex.id, a.balance, today); made.corrected++; }
      continue;
    }
    const acc = addAccount(s, { name: a.name, type: a.type, onBudget: a.onBudget });
    if (a.balance) addStartBalance(s, acc.id, a.balance, today);
    made.accounts++;
  }
  for (const c of prep.categories) {
    const mode = m[c.key]; if (!mode || mode === 'skip') continue;
    let g = s.groups.find((x) => norm(x.name) === norm(c.group));
    let cat = c.name ? s.categories.find((x) => norm(x.name) === norm(c.name)) : null;
    if (!g && !cat) { g = addGroup(s, c.group); made.groups++; }
    if (c.onlyGroup || !c.name) continue;
    const isNew = !cat;
    if (!cat) { cat = addCategory(s, g.id, c.name); made.categories++; }
    if (isNew ? c.monthly > 0 : (mode === 'update' && c.hasMonthly)) { setAssigned(s, month, cat.id, c.monthly); made.assigned++; }
  }
  return made;
}

// ------------------------------------------------------------------ Buchungen
export function txPrompt(s) {
  const cats = s.categories.filter((c) => !c.hidden).map((c) => c.name);
  const accs = s.accounts.filter((a) => !a.closed).map((a) => a.name);
  return `Du hilfst, Buchungen in ein Haushaltsbuch (Schweiz, CHF) zu übertragen. Unten stehen meine Zeilen (Kontoauszug, Liste oder Notizen). Mach daraus GENAU dieses JSON und gib NUR das JSON zurück (kein Text drumherum):
{ "buchungen": [ { "datum": "2026-12-01", "betrag": -23.40, "empfaenger": "Migros", "kategorie": "Essen", "konto": "Privat", "notiz": "" } ] }
Regeln:
- datum: YYYY-MM-DD.
- betrag: in CHF, Ausgaben NEGATIV, Einnahmen POSITIV.
- empfaenger: Geschäft oder Person, kurz und sauber (z. B. «Migros» statt «MIGROS ZUERICH HB 4382»).
- kategorie: genau einer dieser Namen oder leer, wenn keiner klar passt: ${cats.join(', ') || '(keine)'}. Bei Einnahmen: «Lohn» für einen Lohn, sonst «Einnahme».
- konto: genau einer dieser Namen oder leer: ${accs.join(', ') || '(keines)'}.
- notiz: nur wenn nützlich.
- Erfinde nichts. Lass Zeilen weg, die du nicht verstehst.

Meine Zeilen:
`;
}

/** Antwort prüfen. Gibt {items, warnings} zurück. item: {key, date, amount (Rappen), payee, categoryId, categoryGuess, accountId, memo, duplicate, error}. */
export function parseTxImport(text, s, { today } = {}) {
  const j = extractJson(text);
  const list = Array.isArray(j) ? j : j && (j.buchungen ?? j.transaktionen);
  if (!Array.isArray(list)) throw new Error('Erwartet wird ein JSON mit der Liste «buchungen».');
  if (!list.length) throw new Error('Die Liste «buchungen» ist leer.');
  if (list.length > 500) throw new Error('Zu viele Buchungen auf einmal (mehr als 500). Bitte in Teilen importieren.');
  const warnings = [];
  const main = mainAccount(s);
  const items = list.map((r, i) => {
    const date = validDate(r?.datum) ? r.datum : '';
    const amount = toCents(r?.betrag);
    const payee = String(r?.empfaenger ?? '').trim();
    const memo = String(r?.notiz ?? '').trim();
    const acc = r?.konto ? s.accounts.find((a) => !a.closed && norm(a.name) === norm(r.konto)) : null;
    const accountId = (acc || main || {}).id || '';
    let categoryId = '';
    const k = norm(r?.kategorie);
    if (k) {
      if (k === 'lohn' && amount > 0) categoryId = PAYCHECK;
      else if (k === 'einnahme' && amount > 0) categoryId = INCOME;
      else { const c = s.categories.find((x) => norm(x.name) === k); if (c) categoryId = c.id; }
    }
    if (!categoryId && amount > 0) categoryId = INCOME;
    let error = '';
    if (!date) error = 'Datum fehlt oder ist ungültig (erwartet JJJJ-MM-TT).';
    else if (amount == null || amount === 0) error = 'Betrag fehlt oder ist 0.';
    else if (!accountId) error = 'Kein Konto vorhanden.';
    const duplicate = !error && s.transactions.some((t) => t.accountId === accountId && t.date === date && t.amount === amount && norm(t.payee) === norm(payee));
    return { key: 't' + i, date, amount, payee, categoryId, categoryGuess: r?.kategorie ? String(r.kategorie) : '', accountId, memo, duplicate, error };
  });
  const bad = items.filter((x) => x.error).length;
  if (bad) warnings.push(`${bad} Zeile${bad === 1 ? '' : 'n'} mit Fehler (rot markiert), bitte korrigieren oder abwählen.`);
  return { items, warnings };
}

/** Gewählte Buchungen übernehmen. Gibt Zahl der angelegten Buchungen zurück; wirft bei Fehlern, ohne etwas zu speichern (mutate rollt zurück). */
export function applyTxImport(s, items, keys, { cleared = false } = {}) {
  const pick = new Set(keys);
  let n = 0;
  for (const it of items.filter((x) => pick.has(x.key))) {
    if (it.error) throw new Error(`«${it.payee || it.date}»: ${it.error}`);
    const acc = getAccount(s, it.accountId);
    addTransaction(s, { accountId: it.accountId, date: it.date, payee: it.payee, categoryId: acc && acc.onBudget ? (it.categoryId || (it.amount > 0 ? INCOME : null)) : null, memo: it.memo, amount: it.amount, cleared });
    n++;
  }
  return n;
}
