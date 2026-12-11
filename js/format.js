// Zahlen- und Datumsformat an einer Stelle: CHF mit Apostroph (1'234.50), Datum TT.MM.JJJJ.
// Alle Beträge sind ganze Rappen (Integer), nie Fliesskommazahlen.

/** Rappen -> «1'234.50» (ohne Währung). */
export function formatAmount(cents, { sign = false } = {}) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const francs = Math.floor(abs / 100);
  const rp = String(abs % 100).padStart(2, '0');
  const f = String(francs).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  const s = f + '.' + rp;
  if (neg) return '−' + s;
  return sign && cents > 0 ? '+' + s : s;
}

/** Rappen -> «CHF 1'234.50». */
export function formatCHF(cents, opts) {
  return 'CHF ' + formatAmount(cents, opts);
}

/** Eingabe -> Rappen oder null. Erlaubt 1'234.50, 1234,5, -12, +3.- , «CHF 5». Mehr als 2 Nachkommastellen = ungültig. */
export function parseAmount(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (input == null) return null;
  let s = String(input).trim().replace(/chf/i, '').replace(/[\s'’`´ ]/g, '').replace(/−/g, '-');
  if (!s) return null;
  s = s.replace(/\.-$|,-$/, '');                      // «5.-» = 5 Franken
  let neg = false;
  if (s[0] === '-') { neg = true; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
  if (!/^\d*[.,]?\d*$/.test(s) || !/\d/.test(s)) return null;
  const [i, d = ''] = s.split(/[.,]/);
  if (d.length > 2) return null;
  const cents = parseInt(i || '0', 10) * 100 + parseInt((d + '00').slice(0, 2), 10);
  if (!Number.isSafeInteger(cents)) return null;
  return neg ? -cents : cents;
}

/** Rappen -> Text für Eingabefelder («1234.50», ohne Tausendertrenner). */
export function amountToInput(cents) {
  if (!cents) return '0.00';
  const neg = cents < 0, abs = Math.abs(cents);
  return (neg ? '-' : '') + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0');
}

const pad = (n) => String(n).padStart(2, '0');

/** Date -> «YYYY-MM-DD» in lokaler Zeit. */
export function isoDate(d = new Date()) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
export function todayISO() { return isoDate(new Date()); }

/** «YYYY-MM-DD» -> «TT.MM.JJJJ». */
export function formatDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
}

/** Eingabe «TT.MM.JJJJ» (auch «T.M.JJ») oder ISO -> «YYYY-MM-DD» oder null. Prüft, ob das Datum existiert. */
export function parseDate(input) {
  if (!input) return null;
  const s = String(input).trim();
  let y, m, d, mt;
  if ((mt = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; if (y < 100) y += 2000; }
  else return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return y + '-' + pad(m) + '-' + pad(d);
}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** «2026-03» -> «März 2026». */
export function formatMonth(ym) {
  const [y, m] = ym.split('-');
  return MONTHS[+m - 1] + ' ' + y;
}
export function monthOf(isoDateStr) { return isoDateStr.slice(0, 7); }
export function currentMonth() { return monthOf(todayISO()); }
/** Monat verschieben: addMonths('2026-12', 1) = '2027-01'. */
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return Math.floor(t / 12) + '-' + pad((t % 12) + 1);
}
/** Alle Monate von a bis und mit b (aufsteigend). */
export function monthRange(a, b) {
  const out = [];
  for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m);
  return out;
}
export function escapeHtml(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---- Datumsrechnung (rein, ohne Zeitzonen: alles über UTC-Kalenderdaten)
export function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }   // m = 1..12
/** «YYYY-MM-DD» um n Tage verschieben. */
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}
/**
 * Datum um n Monate verschieben. Der Tag bleibt der «Ankertag» (Standard: Tag des Datums), kürzere Monate
 * nehmen den letzten Tag: 31.01. -> 28.02. -> 31.03. (Anker 31); 29.02.2028 -> 28.02.2029 -> ... -> 29.02.2032 (Anker 29).
 */
export function addMonthsToDate(iso, n, anchorDay) {
  const d = +iso.slice(8, 10);
  const ym = addMonths(iso.slice(0, 7), n);
  const day = Math.min(anchorDay || d, daysInMonth(+ym.slice(0, 4), +ym.slice(5, 7)));
  return ym + '-' + pad(day);
}
/** Anzahl Monate von a nach b (b - a), z. B. monthDiff('2026-03', '2026-05') = 2. */
export function monthDiff(a, b) {
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
export function lastDayOfMonth(ym) { return ym + '-' + pad(daysInMonth(+ym.slice(0, 4), +ym.slice(5, 7))); }
