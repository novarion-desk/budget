// Diagramme, selbst als SVG gezeichnet (keine Bibliothek). Die Funktionen geben nur Text zurück und sind rein,
// damit sie sich in Node testen lassen. Farben und Schrift kommen aus dem Stylesheet (Klassen s1/s2/l1, axis, grid …).
// `width` ist die tatsächliche Breite in Pixeln (die Oberfläche misst sie), damit die Schrift auf dem Handy lesbar bleibt.
// Jeder tippbare Wert ist ein <g class="mark" data-i="…" tabindex="0" role="button"> mit grosser unsichtbarer Trefffläche.
import { escapeHtml as esc, formatAmount } from './format.js';

const r1 = (n) => Math.round(n * 10) / 10;

/** Rappen -> kurzer Achsentext in Franken: «1'234», «−500». */
export function compactAmount(cents) {
  const f = Math.round(Math.abs(cents) / 100);
  const s = String(f).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return cents < 0 && f !== 0 ? '−' + s : s;
}

/** Schöne Achse von (höchstens) min bis mindestens max, enthält immer 0. */
export function niceScale(min, max, n = 4) {
  let lo = Math.min(min, 0), hi = Math.max(max, 0);
  if (hi === lo) hi = lo + 10000;
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((x) => x >= raw) || raw;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let i = 0; a + i * step <= b + step / 1000; i++) ticks.push(Math.round((a + i * step) * 100) / 100);
  return { min: a, max: b, step, ticks };
}

const svg = (w, h, inner, cls = '') => `<svg class="ch ${cls}" viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" role="group" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
const mark = (i, label, inner, cls = '') => `<g class="mark${cls ? ' ' + cls : ''}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(label)}">${inner}</g>`;

/** Oben abgerundeter Balken, am Boden gerade. */
function barPath(x, y, w, h, r) {
  if (h <= 0 || w <= 0) return '';
  r = Math.min(r, w / 2, h);
  return `M${r1(x)} ${r1(y + h)}V${r1(y + r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x + r)} ${r1(y)}H${r1(x + w - r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x + w)} ${r1(y + r)}V${r1(y + h)}Z`;
}

function clip(text, max) { return text.length > max ? text.slice(0, Math.max(1, max - 1)) + '…' : text; }

/** Waagrechte Balken (Rangliste). items: [{label, value}] -> pro Zeile Name und Betrag, darunter der Balken. */
export function barsH(items, { width = 340, rowH = 48 } = {}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const maxChars = Math.max(6, Math.floor((width - 96) / 7.4));
  const rows = items.map((it, i) => {
    const top = i * rowH;
    const bw = Math.max(2, (it.value / max) * width);
    return mark(i, `${it.label}: ${formatAmount(it.value)}`,
      `<rect class="hit" x="0" y="${top}" width="${r1(width)}" height="${rowH}"/>` +
      `<text class="lbl" x="0" y="${top + 18}">${esc(clip(it.label, maxChars))}</text>` +
      `<text class="val" x="${r1(width)}" y="${top + 18}" text-anchor="end">${esc(formatAmount(it.value))}</text>` +
      `<rect class="track" x="0" y="${top + 26}" width="${r1(width)}" height="10" rx="5"/>` +
      `<rect class="bar s1" x="0" y="${top + 26}" width="${r1(bw)}" height="10" rx="5"/>`);
  }).join('');
  return svg(width, items.length * rowH, rows, 'bars');
}

function gridLines(scale, y, left, width, right = 0) {
  return scale.ticks.map((t) => `<line class="grid${t === 0 ? ' zero' : ''}" x1="${r1(left)}" x2="${r1(width - right)}" y1="${r1(y(t))}" y2="${r1(y(t))}"/>` +
    `<text class="axis" x="${r1(left - 6)}" y="${r1(y(t) + 4)}" text-anchor="end">${esc(compactAmount(t))}</text>`).join('');
}
const axisLeft = (scale) => Math.max(34, Math.max(...scale.ticks.map((t) => compactAmount(t).length)) * 7 + 12);

/** Gruppierte Balken je Monat. rows: [{label, a, b}] (a = Einnahmen, b = Ausgaben, beide >= 0). */
export function groupedBars(rows, { width = 340, height = 220 } = {}) {
  if (!rows.length) return svg(width, 10, '', 'grouped');
  const top = 8, bottom = 24;
  const scale = niceScale(0, Math.max(0, ...rows.flatMap((r) => [r.a, r.b])), 4);
  const left = axisLeft(scale);
  const plotW = width - left - 4, plotH = height - top - bottom;
  const y = (v) => top + plotH - ((v - scale.min) / (scale.max - scale.min)) * plotH;
  const gw = plotW / rows.length;
  const bw = Math.max(4, Math.min(18, (gw * 0.72 - 2) / 2));
  const skip = gw >= 30 ? 1 : 2;
  const labelled = (i) => (rows.length - 1 - i) % skip === 0;      // vom letzten Monat aus gezählt
  const groups = rows.map((r, i) => {
    const gx = left + i * gw, cx = gx + gw / 2;
    const bar = (v, x, c) => { const p = barPath(x, y(v), bw, y(0) - y(v), Math.min(4, bw / 2)); return p ? `<path class="bar ${c}" d="${p}"/>` : ''; };
    return mark(i, `${r.label}: Einnahmen ${formatAmount(r.a)}, Ausgaben ${formatAmount(r.b)}`,
      `<rect class="hit" x="${r1(gx)}" y="${top}" width="${r1(gw)}" height="${r1(plotH + bottom)}"/>` +
      bar(r.a, cx - bw - 1, 's1') + bar(r.b, cx + 1, 's2') +
      (labelled(i) ? `<text class="axis" x="${r1(cx)}" y="${height - 6}" text-anchor="middle">${esc(r.label)}</text>` : ''));
  }).join('');
  return svg(width, height, gridLines(scale, y, left, width, 4) + groups, 'grouped');
}

/** Liniendiagramm. points: [{label, value}]. */
export function lineChart(points, { width = 340, height = 200 } = {}) {
  if (!points.length) return svg(width, 10, '', 'line');
  const top = 10, bottom = 24, n = points.length;
  const vals = points.map((p) => p.value);
  const scale = niceScale(Math.min(...vals), Math.max(...vals), 4);
  const left = axisLeft(scale);
  const plotW = width - left - 8, plotH = height - top - bottom;
  const y = (v) => top + plotH - ((v - scale.min) / (scale.max - scale.min)) * plotH;
  const x = (i) => (n === 1 ? left + plotW / 2 : left + 10 + (i * (plotW - 20)) / (n - 1));
  const slot = Math.max(28, plotW / n);
  const skip = Math.max(1, Math.ceil((n * 40) / plotW));
  const path = points.map((p, i) => (i ? 'L' : 'M') + r1(x(i)) + ' ' + r1(y(p.value))).join('');
  const marks = points.map((p, i) => mark(i, `${p.label}: ${formatAmount(p.value)}`,
    `<rect class="hit" x="${r1(x(i) - slot / 2)}" y="${top}" width="${r1(slot)}" height="${r1(plotH + bottom)}"/>` +
    `<line class="cross" x1="${r1(x(i))}" x2="${r1(x(i))}" y1="${top}" y2="${r1(top + plotH)}"/>` +
    `<circle class="dot" cx="${r1(x(i))}" cy="${r1(y(p.value))}" r="5"/>` +
    ((n - 1 - i) % skip === 0 ? `<text class="axis" x="${r1(x(i))}" y="${height - 6}" text-anchor="middle">${esc(p.label)}</text>` : ''),
    'pt' + (i === n - 1 ? ' last' : ''))).join('');
  return svg(width, height, gridLines(scale, y, left, width, 8) + `<path class="line l1" d="${path}"/>` + marks, 'line');
}

/** Ringdiagramm. items: [{label, value, c?}] (value > 0). c = Farbnummer 1..8 (sonst fortlaufend). Antippbare Stücke wie bei den anderen Diagrammen. */
export function donut(items, { width = 300 } = {}) {
  const size = Math.max(200, Math.min(width, 260)), R = size / 2 - 22, ring = Math.max(26, Math.round(size * 0.13));
  const cx = size / 2, cy = size / 2, total = items.reduce((n, i) => n + i.value, 0);
  if (!total) return svg(width, 10, '', 'donut');
  let a0 = -Math.PI / 2;
  const pt = (a) => `${r1(cx + R * Math.cos(a))} ${r1(cy + R * Math.sin(a))}`;
  const arcs = items.map((it, i) => {
    const cls = 'p' + (((it.c || i + 1) - 1) % 8 + 1);
    const frac = it.value / total, a1 = a0 + frac * Math.PI * 2;
    let shape;
    if (frac >= 0.9999) shape = `<circle class="slice ${cls}" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(R)}" stroke-width="${ring}"/>`;
    else {
      const gap = Math.min(0.02, (a1 - a0) / 3), s = a0 + gap / 2, e = a1 - gap / 2;
      shape = `<path class="slice ${cls}" stroke-width="${ring}" d="M${pt(s)}A${r1(R)} ${r1(R)} 0 ${e - s > Math.PI ? 1 : 0} 1 ${pt(e)}"/>`;
    }
    a0 = a1;
    return mark(i, `${it.label}: ${formatAmount(it.value)} (${Math.round(frac * 100)} %)`, shape);
  }).join('');
  const w = Math.min(width, size);
  return `<svg class="ch donut" viewBox="0 0 ${r1(size)} ${r1(size)}" width="${r1(w)}" height="${r1(w)}" role="group" xmlns="http://www.w3.org/2000/svg">${arcs}</svg>`;
}
