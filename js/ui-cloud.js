// Anmeldebildschirm, Haushalt anlegen und der Abschnitt «Anmeldung und Abgleich» unter «Mehr».
import * as cloud from './cloud.js';
import { esc, modal, toast, confirmDialog } from './dom.js';
import { actions, rerender } from './ui-common.js';

const HINT = 'budget.cloud.user';
export const hasLoginHint = () => !!localStorage.getItem(HINT);

function gateEl() {
  let g = document.getElementById('gate');
  if (!g) { g = document.createElement('div'); g.id = 'gate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-label', 'Anmelden'); document.body.appendChild(g); }
  return g;
}
export function hideGate() { const g = document.getElementById('gate'); if (g) g.remove(); document.body.classList.remove('gated'); }
export function showGate(message = '', registering = false) {
  const g = gateEl(); document.body.classList.add('gated');
  g.innerHTML = `<form class="gatebox" novalidate>
    <h1>Budget</h1><p class="muted">${registering ? 'Neu registrieren: E-Mail und ein Passwort mit mindestens 6 Zeichen wählen.' : 'Bitte anmelden. Deine Daten sind nur für dich und deine Partnerin / deinen Partner sichtbar.'}</p>
    <label class="f"><span>E-Mail</span><input name="email" type="email" inputmode="email" autocomplete="username" required autofocus></label>
    <label class="f"><span>Passwort</span><input name="pw" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" required></label>
    ${registering ? '<label class="f"><span>Passwort wiederholen</span><input name="pw2" type="password" autocomplete="new-password" required></label>' : ''}
    <p class="err" id="gerr" role="alert"${message ? '' : ' hidden'}>${esc(message)}</p>
    <div class="actions col"><button class="btn primary" type="submit">${registering ? 'Registrieren' : 'Anmelden'}</button>${registering ? '' : '<button class="btn" type="button" id="reset">Passwort vergessen</button>'}<button class="btn" type="button" id="mode">${registering ? 'Ich habe schon ein Konto' : 'Neu registrieren'}</button></div></form>`;
  const f = g.querySelector('form'), err = (t) => { const p = g.querySelector('#gerr'); p.textContent = t; p.hidden = !t; };
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err('');
    if (!f.elements.email.value.trim() || !f.elements.pw.value) return err('Bitte E-Mail und Passwort eingeben.');
    if (registering && f.elements.pw.value !== f.elements.pw2.value) return err('Die beiden Passwörter sind nicht gleich.');
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try { await (registering ? cloud.register : cloud.login)(f.elements.email.value, f.elements.pw.value); localStorage.setItem(HINT, '1'); }
    catch (x) { err(x.message); b.disabled = false; }
  });
  g.querySelector('#mode').addEventListener('click', () => showGate('', !registering));
  const rs = g.querySelector('#reset');
  if (rs) rs.addEventListener('click', async () => {
    if (!f.elements.email.value.trim()) return err('Bitte zuerst die E-Mail eingeben.');
    try { await cloud.resetPassword(f.elements.email.value); err(''); toast('E-Mail zum Zurücksetzen gesendet.'); } catch (x) { err(x.message); }
  });
}

/** Erste Anmeldung ohne Haushalt: Partner-E-Mail erfassen. */
export function openHouseholdDialog() {
  return modal('Gemeinsamen Haushalt anlegen', `<form id="hf" novalidate><p>Die Daten werden mit einer zweiten Person geteilt. Sie meldet sich mit ihrer eigenen E-Mail und ihrem eigenen Passwort an.</p>
    <label class="f"><span>E-Mail der Partnerin / des Partners</span><input name="p" type="email" inputmode="email" value="kevin.bregger@gmail.com" autofocus required></label>
    <p class="err" id="herr" hidden></p><div class="actions"><span class="grow"></span><button class="btn primary" type="submit">Haushalt anlegen</button></div></form>`, (d, close) => {
    const f = d.querySelector('#hf');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await cloud.createHousehold(f.elements.p.value); toast('Haushalt angelegt.'); close(true); }
      catch (x) { const p = d.querySelector('#herr'); p.textContent = x.message; p.hidden = false; }
    });
  });
}

const fmt = (iso) => { if (!iso) return 'noch nie'; const d = new Date(iso); return d.toLocaleDateString('de-CH') + ' ' + d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); };
export function cloudStatusText() {
  const st = cloud.status;
  switch (st.state) {
    case 'signedout': return 'Nicht angemeldet.';
    case 'nohousehold': return 'Angemeldet als ' + st.email + '. Noch kein gemeinsamer Haushalt: deine Daten bleiben vorerst nur auf diesem Gerät. Mit «Haushalt anlegen» teilst du sie mit einer zweiten Person.';
    case 'syncing': return 'Gleiche ab …';
    case 'attention': case 'error': return '⚠ ' + st.message;
    case 'idle': return `Angemeldet als ${st.email}. Teilt mit: ${st.members.filter((m) => m !== st.email).join(', ') || '–'}. Zuletzt abgeglichen: ${fmt(cloud.lastSync())}.`;
    default: return 'Lädt …';
  }
}
/** HTML-Abschnitt für «Mehr» (leer, wenn Firebase nicht eingerichtet ist). */
export function cloudCardHtml() {
  if (!cloud.configured) return '';
  const st = cloud.status;
  return `<h2 class="sec">Anmeldung und Abgleich (Firebase)</h2><div class="card"><p id="cloudstatus">${esc(cloudStatusText())}</p>
    <p class="muted">Dein Haushalt gleicht automatisch ab, sobald du online bist. Ohne Netz arbeitest du lokal weiter.</p>
    <div class="actions wrap">${st.state === 'nohousehold' ? '<button class="btn primary" data-act="cloud-household">Haushalt anlegen</button>' : '<button class="btn primary" data-act="cloud-sync">Jetzt abgleichen</button>'}<button class="btn" data-act="cloud-logout">Abmelden</button></div></div>`;
}
actions['cloud-sync'] = async () => { await cloud.syncNow(); rerender.fn(); };
actions['cloud-household'] = async () => { await openHouseholdDialog(); rerender.fn(); };
actions['cloud-logout'] = async () => {
  if (!await confirmDialog('Abmelden? Die Daten bleiben auf diesem Gerät, bis du dich wieder anmeldest.', 'Abmelden')) return;
  localStorage.removeItem(HINT); await cloud.logout();
};
