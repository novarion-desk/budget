// Darstellung: Automatisch (folgt dem System), Hell, Dunkel oder reines Schwarz. Gilt pro Gerät (nicht in der Sicherung).
export const THEMES = { auto: 'Automatisch', light: 'Hell', dark: 'Dunkel', black: 'Schwarz' };
const KEY = 'budget-theme';
const BAR = { light: '#f2f5fa', dark: '#0f141b', black: '#000000' };

export function getTheme() {
  try { const t = localStorage.getItem(KEY); return THEMES[t] ? t : 'auto'; } catch { return 'auto'; }
}
export function applyTheme(t = getTheme()) {
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  const eff = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = BAR[eff];
}
export function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* privater Modus: nur für diese Sitzung */ }
  applyTheme(t);
}
if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (getTheme() === 'auto') applyTheme('auto'); });
