// KI-Assistent (Google Gemini) direkt aus dem Browser. Der Schlüssel liegt nur im localStorage dieses Geräts:
// nie im Datenstand, nie in Sicherungen, nie im Abgleich. Reine Funktionen (buildPrompt, mapResult) sind ohne DOM testbar.
import { INCOME, PAYCHECK } from './model.js';

const K_KEY = 'budget.ai.key', K_MODEL = 'budget.ai.model';
export const DEFAULT_MODEL = 'gemini-flash-latest';
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export const getKey = () => (ls() && ls().getItem(K_KEY)) || '';
export const getModel = () => (ls() && ls().getItem(K_MODEL)) || DEFAULT_MODEL;
export const hasKey = () => !!getKey();
export function setKey(key, model) {
  const l = ls(); if (!l) return;
  if (key) l.setItem(K_KEY, key.trim()); else l.removeItem(K_KEY);
  if (model && model.trim() && model.trim() !== DEFAULT_MODEL) l.setItem(K_MODEL, model.trim()); else l.removeItem(K_MODEL);
}

/** Anfrage an Gemini. parts: [{text}] oder [{inline_data:{mime_type,data}}]. Mit schema kommt geparstes JSON zurück, sonst Text. */
export async function generate(parts, { schema = null, system = '', signal } = {}) {
  const key = getKey();
  if (!key) throw new Error('Kein KI-Schlüssel gespeichert. Bitte unter Mehr → KI-Assistent eingeben.');
  const body = { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2 } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (schema) { body.generationConfig.responseMimeType = 'application/json'; body.generationConfig.responseSchema = schema; }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60000);
  let r;
  try {
    r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(getModel()) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: signal || ctl.signal
    });
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Die KI hat zu lange gebraucht.' : 'Keine Verbindung zur KI (offline?).'); }
  finally { clearTimeout(timer); }
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).error?.message || ''; } catch {}
    if (r.status === 400 && /api key/i.test(msg)) throw new Error('Der KI-Schlüssel wird nicht akzeptiert. Bitte prüfen.');
    if (r.status === 403) throw new Error('Der KI-Schlüssel hat keine Berechtigung (' + (msg || '403') + ').');
    if (r.status === 404) throw new Error('Das KI-Modell «' + getModel() + '» gibt es nicht. Unter Mehr → KI-Assistent ein anderes Modell eintragen.');
    if (r.status === 429) throw new Error('Das KI-Limit ist erreicht. Bitte später nochmals versuchen.');
    throw new Error('KI-Fehler ' + r.status + (msg ? ': ' + msg.slice(0, 160) : ''));
  }
  const j = await r.json();
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error('Die KI hat nichts geliefert (evtl. blockiert). Bitte anders formulieren.');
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
  const r = await generate(parts, { schema: TX_SCHEMA, system: buildPrompt(s, today) });
  const m = mapResult(s, r, today);
  if (!m.amount) throw new Error('Die KI hat keinen Betrag gefunden. Bitte Text oder Foto prüfen.');
  return m;
}
