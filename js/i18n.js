// Sprache: Deutsch ist Vorgabe. Bei Englisch übersetzt ein Beobachter angezeigte Texte (Text, Platzhalter, Titel) anhand von lang-en.js.
// Was dort nicht steht, bleibt deutsch. Der Wechsel lädt die Seite neu.
import { EN, PATTERNS } from './lang-en.js';

const KEY = 'budget.lang';
export const getLang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'de'; } catch { return 'de'; } };
export function setLang(l) { try { if (l === 'en') localStorage.setItem(KEY, 'en'); else localStorage.removeItem(KEY); } catch { /* ignorieren */ } location.reload(); }

/** Einen deutschen Text übersetzen (englisch: Wörterbuch oder Muster, sonst unverändert). */
export function translate(text, lang = getLang()) {
  if (lang !== 'en' || !text) return text;
  const core = text.trim();
  if (!core) return text;
  let out = EN[core];
  if (out === undefined && core.includes(' · ')) { const parts = core.split(' · '); const tr = parts.map((x) => translate(x, 'en')); if (tr.some((x, i) => x !== parts[i])) out = tr.join(' · '); }
  if (out === undefined) { const lab = /^(Aktivität|Zugewiesen|Verfügbar|Erwartet|Am Ende) (\S.*)$/.exec(core); if (lab && EN[lab[1]]) out = EN[lab[1]] + ' ' + lab[2]; }
  if (out === undefined) { const pre = /^(Überweisung: )(.+)$/.exec(core); if (pre) out = 'Transfer: ' + pre[2]; }
  if (out === undefined) for (const [re, fn] of PATTERNS) { const m = re.exec(core); if (m) { out = fn(...m); break; } }
  if (out === undefined || out === core) return text;
  return text.slice(0, text.indexOf(core)) + out + text.slice(text.indexOf(core) + core.length);
}
export const t = (de) => translate(de);

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);
function walk(node) {
  if (node.nodeType === 3) {
    if (node.parentNode && SKIP.has(node.parentNode.nodeName)) return;
    const v = node.nodeValue, o = translate(v);
    if (o !== v) node.nodeValue = o;
    return;
  }
  if (node.nodeType !== 1 || SKIP.has(node.nodeName)) return;
  for (const a of ATTRS) { if (node.hasAttribute && node.hasAttribute(a)) { const v = node.getAttribute(a), o = translate(v); if (o !== v) node.setAttribute(a, o); } }
  for (const c of node.childNodes) walk(c);
}

let started = false;
export function initI18n() {
  const lang = getLang();
  document.documentElement.lang = lang === 'en' ? 'en-CH' : 'de-CH';
  const sw = document.getElementById('langsw');
  if (sw) { sw.textContent = lang === 'en' ? 'EN' : 'DE'; sw.title = lang === 'en' ? 'Sprache wechseln: Deutsch' : 'Switch language: English'; sw.addEventListener('click', () => setLang(lang === 'en' ? 'de' : 'en')); }
  if (lang !== 'en' || started) return;
  started = true;
  walk(document.body); document.title = translate(document.title);
  new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === 'characterData') walk(r.target);
      else if (r.type === 'attributes') walk(r.target);
      else r.addedNodes.forEach(walk);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
