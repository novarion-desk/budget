// Einrichtungsassistent: Konten, Startsalden, Kategorien, Geld verteilen. Überspringbar, später wieder öffenbar.
import { esc, modal, toast } from './dom.js';
import * as store from './store.js';
import { addAccount, addStartBalance, accountBalance, monthView, setAssigned, ACCOUNT_TYPES } from './model.js';
import { addDefaultCategories, DEFAULT_CATEGORIES } from './seed.js';
import { parseAmount, amountToInput, todayISO, currentMonth, formatMonth } from './format.js';
import { money, listRow } from './ui-common.js';

const STEPS = ['Willkommen', 'Konten', 'Startsalden', 'Kategorien', 'Verteilen'];

export function openWizard() {
  let step = 0;
  const month = currentMonth();
  return modal('Einrichtung', '<div id="wz"></div>', (d, close) => {
    const root = d.querySelector('#wz');
    const finish = (skipped) => { store.mutate((s) => { s.settings.wizardDone = true; }); toast(skipped ? 'Einrichtung beendet. Du kannst sie unter Mehr wieder öffnen.' : 'Fertig! Viel Erfolg mit dem Budget.'); close(true); };
    const dots = () => `<ol class="steps">${STEPS.map((n, i) => `<li class="${i === step ? 'on' : i < step ? 'done' : ''}">${i + 1}. ${n}</li>`).join('')}</ol>`;
    const nav = (nextLabel = 'Weiter', canBack = true) => `<div class="actions"><button class="btn" data-w="skip">Überspringen</button><span class="grow"></span>${canBack && step > 0 ? '<button class="btn" data-w="back">Zurück</button>' : ''}<button class="btn primary" data-w="next">${nextLabel}</button></div>`;
    const err = (t) => { const p = root.querySelector('.err'); if (p) { p.textContent = t; p.hidden = false; } };

    function render() {
      const s = store.get();
      let body = '';
      if (step === 0) {
        body = `<p>Willkommen! In vier kurzen Schritten richtest du dein Budget ein:</p>
          <ol><li>Konten anlegen (privat, Sparen, Bargeld …)</li><li>Aktuellen Kontostand pro Konto eintippen</li><li>Kategorien prüfen</li><li>Das Geld auf Kategorien verteilen</li></ol>
          <p class="muted">Die Beträge tippst du von Hand ein. Alles bleibt auf deinem Gerät, optional mit Sicherung in deinem Google Drive.</p>
          <p><button class="btn" data-w="ynab">Ich komme von YNAB: Daten übernehmen …</button></p>${nav('Los geht\'s', false)}`;
      } else if (step === 1) {
        body = `<p>Welche Konten hast du? «Im Budget» bedeutet: Das Geld auf diesem Konto wird von dir verteilt (üblich für Giro-, Spar- und Bargeld-Konto).</p>
          <div class="card list">${s.accounts.map((a) => `<div class="row static tone-konten"><span class="ico"><svg class="ic" aria-hidden="true"><use href="#i-konten"/></svg></span><span class="rt"><b>${esc(a.name)}</b><small>${ACCOUNT_TYPES[a.type]}${a.onBudget ? '' : ' · ausserhalb des Budgets'}</small></span><span class="rv"></span><span class="chev">${s.transactions.some((t) => t.accountId === a.id) ? '' : `<button class="icon" data-w="rm" data-id="${a.id}" aria-label="Entfernen">✕</button>`}</span></div>`).join('') || '<p class="muted pad">Noch kein Konto.</p>'}</div>
          <form id="wa" class="inline"><input name="name" placeholder="Kontoname, z. B. Privat" required><select name="type">${Object.entries(ACCOUNT_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
          <label class="chk"><input type="checkbox" name="onBudget" checked><span>Im Budget</span></label><button class="btn" type="submit">+ Hinzufügen</button></form>
          <p class="err" hidden></p>${nav()}`;
      } else if (step === 2) {
        const accs = s.accounts.filter((a) => !a.closed);
        body = `<p>Wie viel Geld ist heute auf jedem Konto? Das wird als «Startsaldo» von heute gebucht und landet bei «Zu verteilen».</p>
          ${accs.map((a) => { const has = s.transactions.some((t) => t.accountId === a.id); return `<label class="f"><span>${esc(a.name)}${a.onBudget ? '' : ' (ausserhalb)'}</span>${has ? `<input disabled value="${money(accountBalance(s, a.id))} (bereits erfasst)">` : `<input data-bal="${a.id}" inputmode="decimal" placeholder="0.00">`}</label>`; }).join('') || '<p class="muted">Keine Konten.</p>'}
          <p class="err" hidden></p>${nav()}`;
      } else if (step === 3) {
        const have = s.groups.length > 0;
        body = `<p>${have ? 'Du hast schon Kategorien. Du kannst weitere Standardkategorien dazunehmen oder alles unter Mehr → Kategorien anpassen.' : 'Vorschlag für die Schweiz. Anpassen kannst du alles später unter Mehr → Kategorien.'}</p>
          <div class="cats">${DEFAULT_CATEGORIES.map(([g, c]) => `<div><b>${esc(g)}</b><small>${c.map(esc).join(', ')}</small></div>`).join('')}</div>
          <label class="chk"><input type="checkbox" id="defcats" ${have ? '' : 'checked'}><span>Standardkategorien übernehmen</span></label>${nav()}`;
      } else {
        const v = monthView(s, month);
        const cats = s.categories.filter((c) => !c.hidden);
        body = `<p>Verteile dein Geld für ${formatMonth(month)}. Ziel: «Zu verteilen» auf 0. Zuerst Fixkosten (Miete, Krankenkasse), dann den Rest.</p>
          <div class="rta ${v.toAssign === 0 ? 'ok' : v.toAssign > 0 ? 'warn' : 'bad'} mini" id="wz-rta"><span class="l">Zu verteilen</span><b>CHF ${money(v.toAssign)}</b></div>
          <div class="wcats">${[...s.groups].sort((a, b) => a.sort - b.sort).map((g) => { const cs = cats.filter((c) => c.groupId === g.id); return cs.length ? `<h3>${esc(g.name)}</h3>${cs.map((c) => `<label class="f row"><span>${esc(c.name)}</span><input data-asg="${c.id}" inputmode="decimal" placeholder="0.00" value="${v.assigned[c.id] ? amountToInput(v.assigned[c.id]) : ''}"></label>`).join('')}` : ''; }).join('')}</div>${nav('Fertig')}`;
      }
      root.innerHTML = dots() + body;
    }

    root.addEventListener('submit', (e) => {
      if (e.target.id !== 'wa') return;
      e.preventDefault();
      const f = e.target;
      try { store.mutate((s) => addAccount(s, { name: f.elements.name.value, type: f.elements.type.value, onBudget: f.elements.onBudget.checked })); } catch (x) { return err(x.message); }
      render();
    });
    root.addEventListener('change', (e) => {
      if (e.target.dataset.asg) {
        const raw = e.target.value.trim(), c = raw ? parseAmount(raw) : 0;
        if (c == null) { toast('Ungültiger Betrag.', 'err'); e.target.value = ''; return; }
        store.mutate((s) => setAssigned(s, month, e.target.dataset.asg, c));
        const v = monthView(store.get(), month), box = root.querySelector('#wz-rta');
        box.className = 'rta mini ' + (v.toAssign === 0 ? 'ok' : v.toAssign > 0 ? 'warn' : 'bad'); box.querySelector('b').textContent = 'CHF ' + money(v.toAssign);
      }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-w]'); if (!b) return;
      const w = b.dataset.w;
      if (w === 'skip') return finish(true);
      if (w === 'ynab') { const ok = await (await import('./ui-import.js')).openYnabImport(); if (ok) close(true); return; }
      if (w === 'back') { step--; return render(); }
      if (w === 'rm') { store.mutate((s) => { s.accounts = s.accounts.filter((a) => a.id !== b.dataset.id); }); return render(); }
      if (w === 'next') {
        const s = store.get();
        if (step === 1 && !s.accounts.length) return err('Bitte mindestens ein Konto hinzufügen (oder oben «Überspringen»).');
        if (step === 2) {
          const entries = [...root.querySelectorAll('[data-bal]')].map((i) => [i.dataset.bal, i.value.trim()]).filter(([, v]) => v);
          const parsed = entries.map(([id, v]) => [id, parseAmount(v)]);
          if (parsed.some(([, c]) => c == null)) return err('Bitte gültige Beträge eingeben (z. B. 2\'450.00).');
          store.mutate((st) => parsed.forEach(([id, c]) => addStartBalance(st, id, c, todayISO())));
        }
        if (step === 3 && root.querySelector('#defcats').checked) store.mutate((st) => addDefaultCategories(st));
        if (step === 4) return finish(false);
        step++; render();
      }
    });
    render();
  }, { wide: true });
}
