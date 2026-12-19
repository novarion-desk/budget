// Service Worker: macht die App installierbar und offline nutzbar.
// Zuerst das Netz (Updates kommen sofort an), bei fehlender Verbindung die gespeicherte Kopie.
// Bei jeder Änderung an den Dateien die Versionsnummer erhöhen.
const CACHE = 'budget-v68';
const CORE = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/cloud.js', 'js/firebase-config.js', 'js/ui-cloud.js', 'js/ai.js', 'js/ui-ai.js', 'js/ui-backup.js', 'js/aiimport.js', 'js/ui-aiimport.js', 'js/forecast.js', 'js/wealth.js', 'js/wealthmix.js', 'js/ui-wealth.js', 'js/depots.js', 'js/fx.js', 'js/eodhd.js', 'js/ui-depots.js', 'js/receipts.js', 'js/tags.js', 'js/average.js', 'js/i18n.js', 'js/lang-en.js', 'js/bankimport.js', 'js/ui-bankimport.js', 'js/backup.js', 'js/autobackup.js', 'js/vendor/firebase.js', 'js/charts.js', 'js/db.js', 'js/dom.js', 'js/drive.js', 'js/format.js', 'js/goals.js', 'js/model.js', 'js/reports.js', 'js/scheduled.js', 'js/seed.js', 'js/store.js', 'js/sync.js',
  'js/syncdecision.js', 'js/theme.js', 'js/ui-accounts.js', 'js/ui-budget.js', 'js/ui-common.js', 'js/ui-goals.js', 'js/ui-import.js', 'js/ui-more.js', 'js/ui-reports.js', 'js/ui-scheduled.js', 'js/ui-tx.js', 'js/wizard.js', 'js/ynab.js'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: 'reload' }))))).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    fetch(r, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then((ch) => ch.put(r, c)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m || caches.match('index.html')))
  );
});
