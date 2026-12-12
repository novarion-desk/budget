// Google Drive: eine JSON-Datei «budget-backup.json» im Ordner «Budget Backups» (Scope drive.file, Token nur im Speicher).
// Muster wie drive-backup.js im Repo zeitstrahl. Client-ID ist öffentlich (auf novarion-desk.github.io eingeschränkt).
const CFG = {
  clientId: '274439019701-t5r5cedde8ctlfb6e8m5fcmauv0j97cd.apps.googleusercontent.com',
  scope: 'https://www.googleapis.com/auth/drive.file',
  folder: 'Budget Backups',
  file: 'budget-backup.json'
};
const FLAG = 'budget.drive.connected';
let token = '', tokenExp = 0, folderId = '', fileId = '';

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('Google-Anmeldung nicht ladbar (offline?)'));
    document.head.appendChild(s);
  });
}
export const wasConnected = () => localStorage.getItem(FLAG) === '1';
export const hasToken = () => !!token && Date.now() < tokenExp - 60000;
export function disconnect() {
  try { if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {}); } catch {}
  token = ''; tokenExp = 0; folderId = ''; fileId = '';
  localStorage.removeItem(FLAG);
}

/** Anmelden. interactive=false versucht es ohne Fenster (nur wenn schon früher erlaubt). */
export async function getToken(interactive) {
  if (hasToken()) return token;
  if (!navigator.onLine) throw new Error('Offline');
  if (!(window.google && google.accounts && google.accounts.oauth2)) await loadScript('https://accounts.google.com/gsi/client');
  return new Promise((resolve, reject) => {
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.clientId, scope: CFG.scope,
        callback: (r) => {
          if (r && r.access_token) {
            token = r.access_token; tokenExp = Date.now() + (Number(r.expires_in) || 3000) * 1000;
            localStorage.setItem(FLAG, '1'); resolve(token);
          } else reject(new Error((r && (r.error_description || r.error)) || 'Anmeldung abgebrochen'));
        },
        error_callback: (e) => reject(new Error((e && (e.message || e.type)) || 'Anmeldung nicht möglich'))
      });
      client.requestAccessToken({ prompt: interactive === false ? 'none' : '' });
    } catch (e) { reject(e); }
  });
}

async function api(url, opts = {}) {
  const t = await getToken(true);
  opts.headers = Object.assign({ Authorization: 'Bearer ' + t }, opts.headers || {});
  const r = await fetch(url, opts);
  if (r.status === 401) { token = ''; throw new Error('Google-Anmeldung abgelaufen, bitte erneut verbinden.'); }
  if (!r.ok) { let tx = ''; try { tx = await r.text(); } catch {} throw new Error('Drive-Fehler ' + r.status + (tx ? ': ' + tx.slice(0, 160) : '')); }
  return r;
}
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function ensureFolder() {
  if (folderId) return folderId;
  const qs = `name='${esc(CFG.folder)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const l = await (await api('https://www.googleapis.com/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(qs))).json();
  if (l.files && l.files[0]) folderId = l.files[0].id;
  else {
    const c = await (await api('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: CFG.folder, mimeType: 'application/vnd.google-apps.folder' }) })).json();
    folderId = c.id;
  }
  return folderId;
}

/** Metadaten der Sicherungsdatei: {id, updatedAt (aus appProperties, sonst null), modifiedTime} oder null. */
export async function remoteInfo() {
  const f = await ensureFolder();
  const qs = `name='${esc(CFG.file)}' and '${f}' in parents and trashed=false`;
  const l = await (await api('https://www.googleapis.com/drive/v3/files?orderBy=modifiedTime desc&fields=files(id,modifiedTime,appProperties)&q=' + encodeURIComponent(qs))).json();
  const x = l.files && l.files[0];
  if (!x) { fileId = ''; return null; }
  fileId = x.id;
  return { id: x.id, updatedAt: (x.appProperties && x.appProperties.updatedAt) || null, modifiedTime: x.modifiedTime };
}
export async function remoteRead(id) {
  const r = await api('https://www.googleapis.com/drive/v3/files/' + (id || fileId) + '?alt=media');
  return r.text();
}
/** Datei anlegen oder in-place aktualisieren. */
export async function remoteWrite(doc) {
  const f = await ensureFolder();
  const body = JSON.stringify(doc);
  const props = { updatedAt: doc.updatedAt };
  const meta = fileId ? { appProperties: props } : { name: CFG.file, parents: [f], appProperties: props };
  const boundary = 'bud' + Math.random().toString(36).slice(2);
  const multipart = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
    '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + body + '\r\n--' + boundary + '--';
  const url = fileId
    ? 'https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=multipart&fields=id'
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
  const res = await (await api(url, { method: fileId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: multipart })).json();
  fileId = res.id;
  return res;
}
/** Eigene Sicherungsdatei mit Zeitstempel im Namen neu anlegen (die Abgleich-Datei bleibt unberührt). */
export async function writeBackup(doc, kind = 'manual') {
  const f = await ensureFolder();
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const name = `budget-${kind === 'auto' ? 'auto' : 'sicherung'}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  const meta = { name, parents: [f], appProperties: { updatedAt: doc.updatedAt, kind } };
  const boundary = 'bud' + Math.random().toString(36).slice(2);
  const multipart = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
    '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(doc) + '\r\n--' + boundary + '--';
  const res = await (await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: multipart })).json();
  return res;
}
/** Sicherungen im Ordner, neueste zuerst: [{id, name, modifiedTime, size, auto}] (auto = die Abgleich-Datei). */
export async function listBackups(limit = 30) {
  const f = await ensureFolder();
  const qs = `'${f}' in parents and trashed=false and name contains 'budget-' and mimeType='application/json'`;
  const l = await (await api('https://www.googleapis.com/drive/v3/files?orderBy=modifiedTime desc&pageSize=' + limit + '&fields=files(id,name,modifiedTime,size)&q=' + encodeURIComponent(qs))).json();
  return (l.files || []).map((x) => ({ id: x.id, name: x.name, modifiedTime: x.modifiedTime, size: Number(x.size) || 0, auto: x.name === CFG.file }));
}
export const folderName = CFG.folder;
