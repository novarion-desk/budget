// Kassenzettel-Fotos: nur auf diesem Gerät (IndexedDB), nie im Datenstand, in Sicherungen oder im Abgleich.
// Schlüssel «receipt:<Buchungs-ID>», Wert = JPEG als Data-URL.
import { dbGet, dbSet, dbDel, dbKeys } from './db.js';

const P = 'receipt:';
let ids = new Set();
export async function loadReceipts() { try { ids = new Set((await dbKeys(P)).map((k) => k.slice(P.length))); } catch { ids = new Set(); } return ids; }
export const hasReceipt = (txId) => ids.has(txId);
export async function getReceipt(txId) { try { return (await dbGet(P + txId)) || ''; } catch { return ''; } }
export async function saveReceipt(txId, dataUrl) { await dbSet(P + txId, dataUrl); ids.add(txId); }
export async function removeReceipt(txId) { try { await dbDel(P + txId); } catch {} ids.delete(txId); }
/** Foto verkleinern (max. 1280 px, JPEG 0.7), damit es klein bleibt. */
export async function shrink(file, max = 1280, quality = 0.7) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
