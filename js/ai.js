// KI-Assistent (Google Gemini) direkt aus dem Browser. Der Schlüssel liegt nur im localStorage dieses Geräts:
// nie im Datenstand, nie in Sicherungen, nie im Abgleich. Reine Funktionen (buildPrompt, mapResult) sind ohne DOM testbar.
import { INCOME, PAYCHECK, monthView, accountBalance } from './model.js';
import { addMonths } from './format.js';

const K_KEY = 'budget.ai.key', K_MODEL = 'budget.ai.model';
export const DEFAULT_MODEL = 'auto';   // «auto»: schnellstes verfügbares Modell zuerst, bei Fehler das nächste
const K_LIST = 'budget.ai.models', K_OK = 'budget.ai.lastok';
// Notliste nur, falls die Modellliste von Google nicht ladbar ist (wie im SEK Planer): neue Flash-Lite/Flash-Modelle, keine festen alten Namen
export const STATIC_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export const getKey = () => (ls() && ls().getItem(K_KEY)) || '';
export const getModel = () => (ls() && ls().getItem(K_MODEL)) || DEFAULT_MODEL;
export const hasKey = () => !!getKey();
export function setKey(key, model) {
  const l = ls(); if (!l) return;
  if (key) l.setItem(K_KEY, key.trim()); else l.removeItem(K_KEY);
  if (model && model.trim() && model.trim() !== DEFAULT_MODEL) l.setItem(K_MODEL, model.trim()); else l.removeItem(K_MODEL);
}

/**
 * Modelle aus der Google-Liste (models: [{name, supportedGenerationMethods}]) für die automatische Reihe wählen und ordnen.
 * Nur Flash-Lite und Flash (keine Pro, Bild, TTS, «-latest»-Alias), nur solche, die generateContent können.
 * Gibt es Modelle ab Version 3, gelten nur diese (ältere werden von Google zurückgezogen, «no longer available»).
 * Reihenfolge: Flash-Lite vor Flash (schneller), neuere Version zuerst, stabile vor Vorschau.
 */
export function rankModels(models) {
  const rows = [];
  for (const m of models || []) {
    const name = String(m.name || '').replace(/^models\//, '');
    const x = /^gemini-(\d+(?:\.\d+)?)-(flash-lite|flash)(-preview(?:-[\w-]+)?)?$/.exec(name);
    if (!x || /tts|image|live|embed|audio|thinking|exp/i.test(name)) continue;
    if (m.supportedGenerationMethods && !m.supportedGenerationMethods.includes('generateContent')) continue;
    rows.push({ name, ver: parseFloat(x[1]), tier: x[2] === 'flash-lite' ? 0 : 1, preview: x[3] ? 1 : 0 });
  }
  const newer = rows.filter((r) => r.ver >= 3);
  const use = newer.length ? newer : rows;
  use.sort((a, b) => a.tier - b.tier || b.ver - a.ver || a.preview - b.preview || a.name.localeCompare(b.name));
  return use.map((r) => r.name);
}
/** Reihenfolge der zu versuchenden Modelle: eigene Wahl (falls es sie noch gibt), zuletzt erfolgreiches, dann die Liste von Google. */
async function modelChain() {
  const l = ls(), chosen = l && l.getItem(K_MODEL), key = getKey();
  let list = [];
  try { const c = JSON.parse((l && l.getItem(K_LIST)) || 'null'); if (c && Date.now() - c.at < 6 * 3600000 && c.list.length) list = c.list; } catch {}
  if (!list.length && key) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key } });
      if (r.ok) { list = rankModels((await r.json()).models); if (list.length && l) l.setItem(K_LIST, JSON.stringify({ at: Date.now(), list })); }
    } catch {}
  }
  const base = list.length ? list : STATIC_MODELS;
  const ok = l && l.getItem(K_OK);
  const mine = chosen && (!list.length || list.includes(chosen) || /pro/i.test(chosen)) ? chosen : null;   // veraltete eigene Wahl wird übersprungen
  return [...new Set([mine, ok && base.includes(ok) ? ok : null, ...base].filter(Boolean))].slice(0, 5);
}
export const _resetModels = () => { const l = ls(); if (l) { l.removeItem(K_LIST); l.removeItem(K_OK); } };

/** Anfrage an Gemini. parts: [{text}] oder [{inline_data:{mime_type,data}}]. Mit schema kommt geparstes JSON zurück, sonst Text. */
// Schnelle Aufgaben (Buchung auslesen, Suche) brauchen kein langes Nachdenken. Je nach Modell heisst die Einstellung anders:
// zuerst thinkingLevel «low» (Gemini 3, wie im SEK Planer), dann thinkingBudget 0 (Gemini 2.5), sonst ohne. Die erste, die geht, wird gemerkt.
const THINK_VARIANTS = [{ thinkingLevel: 'low' }, { thinkingBudget: 0 }, null];
let thinkIdx = 0;
export const _resetThink = () => { thinkIdx = 0; };

export async function generate(parts, opts = {}) {
  const chain = await modelChain();
  let last = null; const tried = [];
  for (let i = 0; i < chain.length; i++) {
    try {
      tried.push(chain[i]);
      const r = await generateModel(chain[i], parts, opts);
      const l = ls(); if (l) l.setItem(K_OK, chain[i]);
      return r;
    } catch (e) {
      last = e;
      if (e.gone) { const l = ls(); if (l) { l.removeItem(K_LIST); if (l.getItem(K_OK) === chain[i]) l.removeItem(K_OK); } }   // Liste beim nächsten Mal neu holen
      if (!e.modelFail || i === chain.length - 1) break; thinkIdx = 0;
    }
  }
  if (last && last.modelFail && tried.length > 1) { last.message += ' (' + tried.length + ' Modelle versucht: ' + tried.join(', ') + ')'; }
  throw last;
}

async function generateModel(model, parts, opts) {
  if (!opts.fast) return generateOnce(parts, opts, null, model);
  for (;;) {
    try { return await generateOnce(parts, opts, THINK_VARIANTS[thinkIdx], model); }
    catch (e) {
      if (e.thinking && thinkIdx < THINK_VARIANTS.length - 1) { thinkIdx++; continue; }
      throw e;
    }
  }
}

async function generateOnce(parts, { schema = null, system = '', signal, maxTokens = 0, tools = null, withMeta = false } = {}, think = null, model = DEFAULT_MODEL) {
  const key = getKey();
  if (!key) throw new Error('Kein KI-Schlüssel gespeichert. Bitte unter Mehr → KI-Assistent eingeben.');
  const body = { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2 } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (think) body.generationConfig.thinkingConfig = think;
  if (maxTokens && think) body.generationConfig.maxOutputTokens = maxTokens;
  if (tools) body.tools = tools;
  if (schema) { body.generationConfig.responseMimeType = 'application/json'; body.generationConfig.responseSchema = schema; }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), tools ? 90000 : 60000);
  let r;
  try {
    r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: signal || ctl.signal
    });
  } catch (e) { const er = new Error(e.name === 'AbortError' ? 'Die KI hat zu lange gebraucht.' : 'Keine Verbindung zur KI (offline?).'); er.modelFail = e.name === 'AbortError'; throw er; }
  finally { clearTimeout(timer); }
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).error?.message || ''; } catch {}
    if (think && r.status === 400 && /think/i.test(msg)) { const er = new Error('thinking'); er.thinking = true; throw er; }
    if (r.status === 400 && /api key/i.test(msg)) throw new Error('Der KI-Schlüssel wird nicht akzeptiert. Bitte prüfen.');
    const gone = r.status !== 429 && r.status < 500 && /no longer|deprecat|retired|discontinu|not found|not available/i.test(msg);   // Modell von Google zurückgezogen
    const fail = (m) => { const er = new Error(m); er.modelFail = true; er.gone = gone || r.status === 404; er.model = model; er.googleMsg = msg; er.status = r.status; throw er; };
    if (r.status === 403 && !gone) throw new Error('Der KI-Schlüssel hat keine Berechtigung (' + (msg || '403') + ').');
    const g = msg ? ' Google meldet: «' + msg.replace(/\s+/g, ' ').slice(0, 220) + '»' : '';
    if (r.status === 404 || gone) fail('Das KI-Modell «' + model + '» gibt es nicht.' + g);
    if (r.status === 429) fail('Google lehnt die Anfrage wegen Limit oder Kontingent ab (Modell «' + model + '»).' + g);
    if (r.status >= 500) fail('Das KI-Modell «' + model + '» ist gerade überlastet (' + r.status + ').' + g);
    if (r.status === 400 && /model|not supported|unsupported|schema|response_mime|tool|search|ground/i.test(msg)) fail('Das KI-Modell «' + model + '» kann das nicht.' + g);
    throw new Error('KI-Fehler ' + r.status + (msg ? ': ' + msg.slice(0, 160) : ''));
  }
  const j = await r.json();
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) { const er = new Error('Die KI hat nichts geliefert (evtl. blockiert). Bitte anders formulieren.'); er.modelFail = true; throw er; }
  if (withMeta) { const ch = (j.candidates?.[0]?.groundingMetadata?.groundingChunks || []).map((c) => c.web && { uri: c.web.uri, title: c.web.title }).filter(Boolean); return { text, sources: ch }; }
  if (!schema) return text;
  try { return JSON.parse(text); } catch { throw new Error('Die Antwort der KI war nicht lesbar.'); }
}

export const TX_SCHEMA = {
  type: 'OBJECT',
  properties: {
    art: { type: 'STRING', enum: ['ausgabe', 'einnahme'] },
    betrag: { type: 'NUMBER' },
    empfaenger: { type: 'STRING' },
    datum: { type: 'STRING' },
    kategorie: { type: 'STRING' },
    notiz: { type: 'STRING' }
  },
  required: ['art', 'betrag', 'empfaenger', 'datum']
};

export function buildPrompt(s, today) {
  const names = s.categories.filter((c) => !c.hidden).map((c) => c.name);
  return `Du hilfst beim Erfassen einer Buchung in einer Haushaltsbuch-App (Schweiz, Währung CHF). Heute ist ${today}.
Lies den Text oder den Kassenzettel und gib genau eine Buchung zurück:
- art: «ausgabe» oder «einnahme».
- betrag: positive Zahl in CHF (bei Kassenzetteln der Gesamtbetrag).
- empfaenger: Geschäft oder Person, kurz und sauber (z. B. «Migros» statt «MIGROS ZUERICH HB 4382»).
- datum: YYYY-MM-DD. Relative Angaben («gestern») ab heute rechnen. Fehlt ein Datum, nimm heute.
- kategorie: genau einer dieser Namen oder leer, wenn keiner klar passt: ${names.join(', ') || '(keine)'}. Bei Einnahmen: «Lohn», wenn es ein Lohn ist, sonst «Einnahme».
- notiz: kurz, nur wenn nützlich.
Erfinde nichts.`;
}

const norm = (x) => String(x || '').trim().toLowerCase();
/** KI-Antwort in Formularwerte übersetzen. Gibt {type, amount (Rappen), payee, date, categoryId, memo, unknownCategory} zurück. */
export function mapResult(s, r, today) {
  const type = r.art === 'einnahme' ? 'in' : 'out';
  const cents = Math.round(Math.abs(Number(r.betrag) || 0) * 100);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(r.datum || '') ? r.datum : today;
  let categoryId = '', unknown = '';
  const k = norm(r.kategorie);
  if (k) {
    if (type === 'in' && k === 'lohn') categoryId = PAYCHECK;
    else if (type === 'in' && k === 'einnahme') categoryId = INCOME;
    else {
      const c = s.categories.find((x) => norm(x.name) === k);
      if (c && type === 'out') categoryId = c.id; else if (c) categoryId = c.id; else unknown = r.kategorie;
    }
  }
  if (type === 'in' && !categoryId) categoryId = INCOME;
  return { type, amount: cents, payee: String(r.empfaenger || '').trim(), date, categoryId, memo: String(r.notiz || '').trim(), unknownCategory: unknown };
}

/** Text und/oder Bild lesen und als Buchung zurückgeben (gemappt). image: {mime, data (base64)} */
export async function parseTransaction(s, { text = '', image = null, today }) {
  const parts = [{ text: (text ? 'Text: ' + text : 'Siehe Bild.') }];
  if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.data } });
  const r = await generate(parts, { schema: TX_SCHEMA, system: buildPrompt(s, today), fast: true, maxTokens: 400 });
  const m = mapResult(s, r, today);
  if (!m.amount) throw new Error('Die KI hat keinen Betrag gefunden. Bitte Text oder Foto prüfen.');
  return m;
}

// ---------------------------------------------------------------- Teil 2: Fragen, Rückblick, Suche
const chf = (c) => Math.round(c) / 100;

/** Kompakte Zusammenfassung für die KI: Monatssummen pro Kategorie und Kontostände. Keine einzelnen Buchungen, keine Empfänger. */
export function budgetSummary(s, today, months = 12) {
  const cur = today.slice(0, 7);
  const groups = new Map(s.groups.map((g) => [g.id, g.name]));
  const cats = s.categories.filter((c) => !c.hidden);
  const out = { heute: today, waehrung: 'CHF', monate: [], konten: [] };
  for (let i = months - 1; i >= 0; i--) {
    const m = addMonths(cur, -i), v = monthView(s, m);
    const kategorien = cats.map((c) => ({ name: c.name, gruppe: groups.get(c.groupId) || '', zugewiesen: chf(v.assigned[c.id] || 0), ausgegeben: chf(-(v.activity[c.id] || 0)), verfuegbar: chf(v.available[c.id] || 0) }))
      .filter((k) => k.zugewiesen || k.ausgegeben || k.verfuegbar);
    out.monate.push({ monat: m, einnahmen: chf(v.income), zuVerteilen: chf(v.toAssign), kategorien });
  }
  out.konten = s.accounts.filter((a) => !a.closed).map((a) => ({ name: a.name, imBudget: !!a.onBudget, saldo: chf(accountBalance(s, a.id)) }));
  return out;
}

const SYS_ASK = `Du bist der Assistent einer Haushaltsbuch-App (Schweiz, CHF). Du bekommst eine Zusammenfassung des Budgets als JSON und eine Frage.
Antworte auf Deutsch, kurz und konkret (höchstens etwa 8 Sätze), mit Zahlen aus der Zusammenfassung. Nenne Beträge als CHF mit zwei Nachkommastellen.
«ausgegeben» sind Ausgaben (positiv), «zugewiesen» ist das Budget, «verfuegbar» das, was übrig ist (negativ = überzogen).
Erfinde nichts. Wenn die Zusammenfassung die Antwort nicht hergibt, sag das und nenne, was fehlt.`;

/** Frage ans Budget. history: [{role:'user'|'ai', text}] (bisheriges Gespräch, ohne die neue Frage). */
export async function ask(s, question, { history = [], today } = {}) {
  const summary = JSON.stringify(budgetSummary(s, today));
  const chat = history.map((h) => (h.role === 'user' ? 'Frage: ' : 'Antwort: ') + h.text).join('\n');
  const text = 'Zusammenfassung des Budgets (JSON):\n' + summary + (chat ? '\n\nBisheriges Gespräch:\n' + chat : '') + '\n\nNeue Frage: ' + question;
  return (await generate([{ text }], { system: SYS_ASK })).trim();
}

/** Monatsrückblick (month = 'YYYY-MM') mit Vergleich zu den Vormonaten und Spartipps. */
export async function review(s, month, today) {
  const sum = budgetSummary(s, today, 6);
  sum.monate = sum.monate.filter((m) => m.monat <= month).slice(-4);
  const text = 'Zusammenfassung des Budgets (JSON):\n' + JSON.stringify(sum) +
    '\n\nSchreibe einen Monatsrückblick für ' + month + ': 5 bis 8 Sätze. Was war auffällig gegenüber den Vormonaten (Ausgaben, Überzogenes, Einnahmen)? Dann 2 bis 3 konkrete, realistische Spartipps aus den Zahlen. Verwende «- » für Aufzählungen, kein anderes Markdown.';
  return (await generate([{ text }], { system: SYS_ASK })).trim();
}

export const FILTER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    suche: { type: 'STRING' }, kategorie: { type: 'STRING' }, konto: { type: 'STRING' },
    monat: { type: 'STRING' }, art: { type: 'STRING', enum: ['alle', 'ausgaben', 'einnahmen', 'ueberweisungen', 'vorgemerkt'] }
  },
  required: ['art']
};
export function filterPrompt(s, today) {
  return `Du übersetzt eine Suchanfrage in Filter für eine Buchungsliste. Heute ist ${today}.
Felder: suche (Freitext für Empfänger oder Notiz, sonst leer), kategorie (genau einer dieser Namen oder leer: ${s.categories.filter((c) => !c.hidden).map((c) => c.name).join(', ') || '(keine)'}),
konto (genau einer dieser Namen oder leer: ${s.accounts.filter((a) => !a.closed).map((a) => a.name).join(', ') || '(keine)'}), monat (YYYY-MM oder leer; «letzten Monat» ab heute rechnen), art (alle, ausgaben, einnahmen, ueberweisungen, vorgemerkt).
Setze nur, was die Anfrage verlangt. Beispiel: «alles fürs Auto im Oktober» → passende Kategorie oder suche «Auto», monat 2026-10.`;
}
/** KI-Antwort in die Filterwerte der Buchungsliste umsetzen. */
export function mapFilter(s, r) {
  const norm2 = (x) => String(x || '').trim().toLowerCase();
  const cat = r.kategorie ? s.categories.find((c) => norm2(c.name) === norm2(r.kategorie)) : null;
  const acc = r.konto ? s.accounts.find((a) => norm2(a.name) === norm2(r.konto)) : null;
  const type = { ausgaben: 'out', einnahmen: 'in', ueberweisungen: 'transfer', vorgemerkt: 'pending' }[r.art] || '';
  return { q: String(r.suche || '').trim(), month: /^\d{4}-\d{2}$/.test(r.monat || '') ? r.monat : '', categoryId: cat ? cat.id : '', accountId: acc ? acc.id : '', type };
}
export async function parseFilter(s, text, today) {
  const r = await generate([{ text }], { schema: FILTER_SCHEMA, system: filterPrompt(s, today), fast: true, maxTokens: 500 });
  return mapFilter(s, r);
}
