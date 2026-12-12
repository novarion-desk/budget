// Cloudflare-Worker: Vermittler zwischen der Budget-App und eodhd.com (Browser dürfen eodhd.com nicht direkt abfragen: CORS).
// - Leitet nur GET-Anfragen auf drei erlaubte Pfade weiter (Suche per ISIN oder Name, Tageskurse, Verbrauch).
// - Der API-Schlüssel kommt von der App im Header «x-eod-key», wird nur für diese eine Anfrage an eodhd.com gehängt und nirgends gespeichert oder protokolliert.
// - Antwortet nur der erlaubten Herkunft (Variable ALLOWED_ORIGIN, z. B. https://novarion-desk.github.io).
const UPSTREAM = 'https://eodhd.com/api';
const PATHS = [/^\/search\/[A-Za-z0-9._%+-]{1,120}$/, /^\/eod\/[A-Za-z0-9._-]{1,40}$/, /^\/user$/];
const PARAMS = new Set(['limit', 'from', 'to', 'order', 'period', 'fmt']);

const cors = (origin) => ({
  'access-control-allow-origin': origin,
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'x-eod-key',
  'access-control-max-age': '86400',
  vary: 'Origin'
});
const reply = (status, text, origin) => new Response(text, { status, headers: { ...(origin ? cors(origin) : {}), 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function handle(request, env = {}, fetchFn = fetch) {
  const allowed = env.ALLOWED_ORIGIN || 'https://novarion-desk.github.io';
  const origin = request.headers.get('origin') || '';
  if (origin !== allowed) return reply(403, 'Herkunft nicht erlaubt.', '');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== 'GET') return reply(405, 'Nur GET.', origin);
  const url = new URL(request.url);
  if (!PATHS.some((re) => re.test(url.pathname))) return reply(404, 'Pfad nicht erlaubt.', origin);
  const key = (request.headers.get('x-eod-key') || '').trim();
  if (!/^[A-Za-z0-9._-]{8,80}$/.test(key)) return reply(401, 'Schlüssel fehlt oder ist ungültig.', origin);
  const qs = new URLSearchParams();
  for (const [k, v] of url.searchParams) if (PARAMS.has(k) && v.length <= 40) qs.set(k, v);
  qs.set('fmt', 'json'); qs.set('api_token', key);
  let up;
  try { up = await fetchFn(UPSTREAM + url.pathname + '?' + qs.toString(), { headers: { accept: 'application/json' } }); } catch { return reply(502, 'eodhd.com nicht erreichbar.', origin); }
  return new Response(up.body, { status: up.status, headers: { ...cors(origin), 'content-type': up.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' } });
}

export default { fetch: (request, env) => handle(request, env) };
