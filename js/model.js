// Datenmodell und Berechnungen. Reines JavaScript ohne Browser-Abhängigkeiten (läuft auch in Node für die Tests).
// Alle Beträge sind ganze Rappen. Verfügbar, Zu verteilen usw. werden IMMER aus den Rohdaten berechnet, nie gespeichert.
import { monthOf, monthRange, addMonths, addMonthsToDate } from './format.js';

export const SCHEMA_VERSION = 2;
/** Pseudo-Kategorie für Einnahmen: erhöht «Zu verteilen» im Monat der Buchung. */
export const INCOME = 'income';
/** «Lohn»: Einnahme, die immer für den Folgemonat zählt (bei «Zu verteilen»). */
export const PAYCHECK = 'paycheck';
export const isIncome = (id) => id === INCOME || id === PAYCHECK;
export const ACCOUNT_TYPES = { checking: 'Girokonto', savings: 'Sparkonto', cash: 'Bargeld' };

let counter = 0;
export function uid() {
  const c = globalThis.crypto;
  if (c && c.randomUUID) return c.randomUUID();
  return 'id' + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 8);
}

export function emptyState() {
  return {
    schema: SCHEMA_VERSION,
    updatedAt: new Date(0).toISOString(),
    accounts: [],            // {id, name, type, onBudget, closed}
    groups: [],              // {id, name, sort, hidden}
    categories: [],          // {id, name, groupId, sort, hidden, goal: null}   (goal: {type: 'monthly'|'byDate'|'minimum', amount, dueDate?} oder null, siehe goals.js)
    transactions: [],        // {id, accountId, date, payee, categoryId, memo, amount, splits, transferAccountId, transferTxnId, kind}
    budgets: {},             // {'YYYY-MM': {categoryId: Rappen zugewiesen}}
    scheduled: [],           // geplante Buchungen, siehe scheduled.js
    depots: [],              // Depots/Portfolios ausserhalb des Budgets, siehe depots.js
    assets: [],              // Vermögensposten (Haus, PK, 3. Säule, Hypothek …), siehe wealth.js
    settings: { wizardDone: false, showAge: true, favorites: [], mainAccountId: null }
  };
}

/** Schema-Migration für gespeicherte Daten und Sicherungen. Fügt fehlende Felder hinzu. */
export function migrate(doc) {
  const s = Object.assign(emptyState(), doc);
  s.settings = Object.assign({ wizardDone: false, showAge: true, favorites: [], mainAccountId: null }, s.settings || {});
  if (!Array.isArray(s.settings.favorites)) s.settings.favorites = [];
  s.scheduled = s.scheduled || [];
  s.depots = Array.isArray(s.depots) ? s.depots : [];
  s.assets = Array.isArray(s.assets) ? s.assets : [];
  s.budgets = s.budgets || {};
  s.categories.forEach((c) => { if (!validGoal(c.goal)) c.goal = null; if (!('accountId' in c)) c.accountId = null; });
  s.scheduled = s.scheduled.filter((x) => x && x.id && x.frequency && /^\d{4}-\d{2}-\d{2}$/.test(x.nextDate || ''));
  s.scheduled.forEach((x) => {
    if (!('toAccountId' in x)) x.toAccountId = null;
    if (!('categoryId' in x)) x.categoryId = null;
    if (!x.payee) x.payee = '';
    if (!x.memo) x.memo = '';
    if (!x.anchorDay) x.anchorDay = +x.nextDate.slice(8, 10);
  });
  s.transactions.forEach((t) => {
    if (!t.splits) t.splits = null;
    if (!('transferAccountId' in t)) t.transferAccountId = null;
    if (!('transferTxnId' in t)) t.transferTxnId = null;
    if (!t.kind) t.kind = 'normal';
  });
  s.schema = SCHEMA_VERSION;
  return s;
}

export const GOAL_TYPES = { monthly: 'Monatlich', byDate: 'Bis zu einem Datum', minimum: 'Mindestbestand' };
export function validGoal(g) {
  if (!g || typeof g !== 'object' || !GOAL_TYPES[g.type]) return false;
  if (!Number.isInteger(g.amount) || g.amount <= 0) return false;
  return g.type !== 'byDate' || /^\d{4}-\d{2}-\d{2}$/.test(g.dueDate || '');
}

// ---------------------------------------------------------------- Abfragen
export const getAccount = (s, id) => s.accounts.find((a) => a.id === id);
export const getCategory = (s, id) => s.categories.find((c) => c.id === id);
export const getTxn = (s, id) => s.transactions.find((t) => t.id === id);

export function categoryName(s, id) {
  if (id === INCOME) return 'Einnahme';
  if (id === PAYCHECK) return 'Lohn';
  const c = getCategory(s, id);
  return c ? c.name : '';
}

// ---------------------------------------------------------------- Konten
export function addAccount(s, { name, type = 'checking', onBudget = true }) {
  name = String(name || '').trim();
  if (!name) throw new Error('Bitte einen Namen eingeben.');
  if (!ACCOUNT_TYPES[type]) throw new Error('Unbekannter Kontotyp.');
  const a = { id: uid(), name, type, onBudget: !!onBudget, closed: false };
  s.accounts.push(a);
  return a;
}
export function updateAccount(s, id, patch) {
  const a = getAccount(s, id);
  if (!a) throw new Error('Konto nicht gefunden.');
  if ('name' in patch) {
    const n = String(patch.name || '').trim();
    if (!n) throw new Error('Bitte einen Namen eingeben.');
    a.name = n;
  }
  if ('type' in patch && ACCOUNT_TYPES[patch.type]) a.type = patch.type;
  if ('closed' in patch) a.closed = !!patch.closed;
  if ('onBudget' in patch && !!patch.onBudget !== a.onBudget) {
    if (s.transactions.some((t) => t.accountId === id)) throw new Error('«Im Budget» lässt sich nur ändern, solange das Konto keine Buchungen hat.');
    a.onBudget = !!patch.onBudget;
  }
  return a;
}
/**
 * Konto zwischen «im Budget» und «ausserhalb des Budgets» umstellen, auch mit Buchungen.
 * Im → ausserhalb: Buchungen des Kontos verlieren ihre Kategorie (Startsaldo/Einnahmen zählen nicht mehr bei «Zu verteilen»).
 * Überweisungen zu Budget-Konten werden zu Ausgaben/Einnahmen in `transferCategoryId` (das Geld verlässt das Budget).
 * Ausserhalb → im: Buchungen werden zu «Einnahme (zu verteilen)», Überweisungen zu Budget-Konten ohne Kategorie.
 * Beträge und Kontostände bleiben unverändert; Splits auf dem Konto verhindern die Umstellung. Gibt die Zahl geänderter Buchungen zurück.
 */
export function accountSwitchInfo(s, id) {
  const a = getAccount(s, id);
  const mine = s.transactions.filter((t) => t.accountId === id);
  const transfers = mine.filter((t) => t.transferTxnId && getTxn(s, t.transferTxnId) && getAccount(s, getTxn(s, t.transferTxnId).accountId).onBudget);
  return { count: mine.length, splits: mine.filter((t) => t.splits).length, transfers: transfers.length, transferSum: transfers.reduce((n, t) => n + t.amount, 0), balance: mine.reduce((n, t) => n + t.amount, 0), onBudget: !!(a && a.onBudget) };
}
export function setAccountOnBudget(s, id, onBudget, transferCategoryId = null) {
  const a = getAccount(s, id);
  if (!a) throw new Error('Konto nicht gefunden.');
  onBudget = !!onBudget;
  if (a.onBudget === onBudget) return 0;
  const info = accountSwitchInfo(s, id);
  if (info.splits) throw new Error('Auf diesem Konto gibt es Split-Buchungen. Bitte zuerst die Splits auflösen.');
  if (!onBudget && info.transfers && !transferCategoryId) throw new Error('Bitte eine Kategorie für die Überweisungen wählen (z. B. «Sparen»).');
  if (transferCategoryId && !isIncome(transferCategoryId) && !getCategory(s, transferCategoryId)) throw new Error('Kategorie nicht gefunden.');
  let n = 0;
  for (const t of s.transactions) {
    if (t.accountId !== id) continue;
    if (t.transferTxnId) {
      const o = getTxn(s, t.transferTxnId), oa = o && getAccount(s, o.accountId);
      if (o && oa && oa.onBudget) {
        if (!onBudget) { o.categoryId = transferCategoryId; t.categoryId = null; }
        else { o.categoryId = null; t.categoryId = null; }
      } else if (o && oa) t.categoryId = onBudget ? INCOME : null;   // Gegenseite ausserhalb: Geld kommt/geht ins Budget
    } else t.categoryId = onBudget ? INCOME : null;
    n++;
  }
  a.onBudget = onBudget;
  for (const x of s.scheduled) {
    if (x.accountId !== id && x.toAccountId !== id) continue;
    if (!x.toAccountId) { x.categoryId = onBudget ? (x.categoryId || null) : null; continue; }
    const other = getAccount(s, x.accountId === id ? x.toAccountId : x.accountId);
    x.categoryId = other && other.onBudget !== onBudget ? (x.categoryId || transferCategoryId || null) : null;
  }
  for (const c of s.categories) if (c.accountId === id && !onBudget) c.accountId = null;
  return n;
}
/** Kontostand. Mit asOf (YYYY-MM-DD) zählen nur Buchungen bis und mit diesem Tag; Zukunftsbuchungen sind «vorgemerkt». */
export function accountBalance(s, accountId, asOf = null) {
  let sum = 0;
  for (const t of s.transactions) if (t.accountId === accountId && (!asOf || t.date <= asOf)) sum += t.amount;
  return sum;
}
/** Summe der vorgemerkten (zukünftigen) Buchungen eines Kontos. */
export function pendingTotal(s, accountId, asOf) {
  let sum = 0;
  for (const t of s.transactions) if (t.accountId === accountId && t.date > asOf) sum += t.amount;
  return sum;
}
/** Hauptkonto: das gewählte (wenn offen), sonst das erste offene Budget-Konto, sonst das erste offene. */
export function mainAccount(s) {
  const open = s.accounts.filter((a) => !a.closed);
  return open.find((a) => a.id === s.settings.mainAccountId) || open.find((a) => a.onBudget) || open[0] || null;
}
export function setMainAccount(s, id) {
  const a = getAccount(s, id);
  if (!a || a.closed) throw new Error('Konto nicht gefunden.');
  s.settings.mainAccountId = id;
}

// ---------------------------------------------------------------- Kategorien

/** Favoriten (Schnellwahl beim Erfassen): zuerst die markierten, sonst die am häufigsten genutzten Ausgabe-Kategorien der letzten 120 Tage. */
export function favoriteCategories(s, today, limit = 8) {
  const ok = (id) => { const c = getCategory(s, id); return c && !c.hidden; };
  const marked = (s.settings.favorites || []).filter(ok);
  if (marked.length) return marked.slice(0, limit);
  const since = new Date(new Date(today + 'T00:00:00Z').getTime() - 120 * 86400000).toISOString().slice(0, 10);
  const n = new Map();
  for (const t of s.transactions) {
    if (t.date < since || t.transferTxnId || t.amount >= 0) continue;
    const lines = t.splits || [{ categoryId: t.categoryId }];
    for (const p of lines) if (p.categoryId && ok(p.categoryId)) n.set(p.categoryId, (n.get(p.categoryId) || 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}
export function toggleFavorite(s, id) {
  if (!getCategory(s, id)) throw new Error('Kategorie nicht gefunden.');
  const f = s.settings.favorites;
  const i = f.indexOf(id);
  if (i >= 0) f.splice(i, 1); else f.push(id);
}
export function addGroup(s, name) {
  name = String(name || '').trim();
  if (!name) throw new Error('Bitte einen Namen eingeben.');
  const g = { id: uid(), name, sort: s.groups.length, hidden: false };
  s.groups.push(g);
  return g;
}
export function addCategory(s, groupId, name) {
  name = String(name || '').trim();
  if (!name) throw new Error('Bitte einen Namen eingeben.');
  if (!s.groups.some((g) => g.id === groupId)) throw new Error('Gruppe nicht gefunden.');
  const sort = s.categories.filter((c) => c.groupId === groupId).length;
  const c = { id: uid(), name, groupId, sort, hidden: false, goal: null, accountId: null };
  s.categories.push(c);
  return c;
}
/** Unterpunkte einer Kategorie (nur Beschriftung für Buchungen, das Budget bleibt pro Kategorie). */
export function getSubs(s, catId) {
  const c = getCategory(s, catId);
  return c && Array.isArray(c.subs) ? c.subs : [];
}
export function setSubs(s, catId, list) {
  const c = getCategory(s, catId);
  if (!c) throw new Error('Kategorie nicht gefunden.');
  const seen = new Set(), out = [];
  for (const raw of list || []) {
    const n = String(raw || '').trim().slice(0, 40);
    if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); }
  }
  if (out.length) c.subs = out; else delete c.subs;   // ohne Unterpunkte bleibt das Feld weg (ältere Stände unverändert)
  return out;
}
/** Summe pro Unterpunkt einer Kategorie im Monat (Ausgaben negativ, wie «Aktivität»). Nur Buchungen ohne Split. */
export function subTotals(s, month, catId) {
  const onBudget = new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));
  const sums = new Map();
  for (const t of s.transactions) {
    if (t.categoryId !== catId || t.splits || !onBudget.has(t.accountId) || monthOf(t.date) !== month) continue;
    const k = t.sub || '';
    sums.set(k, (sums.get(k) || 0) + t.amount);
  }
  const names = [...getSubs(s, catId)];
  for (const k of sums.keys()) if (k && !names.includes(k)) names.push(k);   // alte Beschriftung, die nicht mehr in der Liste steht
  const rows = names.map((name) => ({ name, activity: sums.get(name) || 0 }));
  if (sums.has('')) rows.push({ name: '', activity: sums.get('') });
  return rows;
}
export function renameGroup(s, id, name) {
  const g = s.groups.find((x) => x.id === id);
  name = String(name || '').trim();
  if (!g || !name) throw new Error('Ungültiger Name.');
  g.name = name;
}
export function renameCategory(s, id, name) {
  const c = getCategory(s, id);
  name = String(name || '').trim();
  if (!c || !name) throw new Error('Ungültiger Name.');
  c.name = name;
}
/** Standard-Konto einer Kategorie setzen (null = Hauptkonto). Nur offene Budget-Konten. */
export function setCategoryAccount(s, categoryId, accountId) {
  const c = s.categories.find((x) => x.id === categoryId);
  if (!c) throw new Error('Kategorie nicht gefunden.');
  if (!accountId) { c.accountId = null; return; }
  const a = getAccount(s, accountId);
  if (!a || a.closed || !a.onBudget) throw new Error('Bitte ein offenes Konto im Budget wählen.');
  c.accountId = a.id;
}
/** Konto, von dem Ausgaben dieser Kategorie normalerweise abgehen (eigenes Standard-Konto, sonst Hauptkonto). */
export function categoryAccountId(s, categoryId) {
  const c = s.categories.find((x) => x.id === categoryId);
  const a = c && c.accountId ? getAccount(s, c.accountId) : null;
  if (a && !a.closed && a.onBudget) return a.id;
  const m = mainAccount(s);
  return m ? m.id : null;
}
/** Abgleich pro Budget-Konto: «ist drauf» (Kontostand) gegen «sollte drauf sein» (Verfügbar der Kategorien dieses Kontos; «Zu verteilen» beim Hauptkonto). */
export function accountPlan(s, month, today) {
  const v = monthView(s, month);
  const open = s.accounts.filter((a) => a.onBudget && !a.closed);
  const should = new Map(open.map((a) => [a.id, 0]));
  const fallback = mainAccount(s);
  const fbId = fallback && should.has(fallback.id) ? fallback.id : (open[0] && open[0].id);
  for (const c of s.categories) {
    const id = c.accountId && should.has(c.accountId) ? c.accountId : fbId;
    if (id) should.set(id, should.get(id) + (v.available[c.id] || 0));
  }
  if (fbId) should.set(fbId, should.get(fbId) + (v.toAssign || 0));
  return open.map((a) => { const is = accountBalance(s, a.id, today); const sh = should.get(a.id) || 0; return { accountId: a.id, is, should: sh, diff: is - sh }; });
}
/** Sparziel einer Kategorie setzen (goal = null entfernt es). */
export function setGoal(s, id, goal) {
  const c = getCategory(s, id);
  if (!c) throw new Error('Kategorie nicht gefunden.');
  if (goal == null) { c.goal = null; return; }
  if (!GOAL_TYPES[goal.type]) throw new Error('Unbekannte Zielart.');
  if (!Number.isInteger(goal.amount) || goal.amount <= 0) throw new Error('Bitte einen Betrag grösser als 0 eingeben.');
  if (goal.type === 'byDate' && !DATE_RE.test(goal.dueDate || '')) throw new Error('Bitte ein gültiges Datum angeben.');
  c.goal = { type: goal.type, amount: goal.amount, ...(goal.type === 'byDate' ? { dueDate: goal.dueDate } : {}) };
}
export function setHidden(s, kind, id, hidden) {
  const o = (kind === 'group' ? s.groups : s.categories).find((x) => x.id === id);
  if (o) o.hidden = !!hidden;
}
/** Eintrag in seiner Liste um eine Position verschieben (dir = -1 hoch, +1 runter). */
export function moveSort(s, kind, id, dir) {
  const list = kind === 'group' ? s.groups : s.categories.filter((c) => c.groupId === getCategory(s, id)?.groupId);
  list.sort((a, b) => a.sort - b.sort);
  const i = list.findIndex((x) => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  list.forEach((x, k) => { x.sort = k; });
  const t = list[i].sort; list[i].sort = list[j].sort; list[j].sort = t;
}
/** Kategorie in andere Gruppe verschieben. */
export function moveCategoryToGroup(s, id, groupId) {
  const c = getCategory(s, id);
  if (!c || !s.groups.some((g) => g.id === groupId)) return;
  c.groupId = groupId;
  c.sort = s.categories.filter((x) => x.groupId === groupId).length;
}
export function categoryUsed(s, id) {
  return s.transactions.some((t) => t.categoryId === id || (t.splits || []).some((p) => p.categoryId === id)) ||
    Object.values(s.budgets).some((m) => m[id]);
}
/** Löschen nur ohne Daten, sonst nur ausblenden. */
export function deleteCategory(s, id) {
  if (categoryUsed(s, id)) throw new Error('Die Kategorie hat Buchungen oder Zuweisungen und kann nur ausgeblendet werden.');
  s.categories = s.categories.filter((c) => c.id !== id);
}
/**
 * Kategorie löschen: Buchungen (auch Split-Zeilen) und geplante Buchungen wandern in die Zielkategorie (Pflicht, wenn es welche gibt).
 * Die Zuweisungen der Kategorie fallen weg, ein Rest-Saldo geht dadurch zurück in «Zu verteilen».
 */
export function deleteCategoryMoving(s, id, targetId) {
  if (!getCategory(s, id)) throw new Error('Kategorie nicht gefunden.');
  const used = s.transactions.some((t) => t.categoryId === id || (t.splits || []).some((p) => p.categoryId === id)) || s.scheduled.some((x) => x.categoryId === id);
  if (used) {
    if (!targetId || targetId === id || !getCategory(s, targetId)) throw new Error('Bitte eine andere Kategorie wählen, in die alles verschoben wird.');
    for (const t of s.transactions) {
      if (t.categoryId === id) { t.categoryId = targetId; delete t.sub; }
      if (t.splits) t.splits.forEach((p) => { if (p.categoryId === id) p.categoryId = targetId; });
    }
    s.scheduled.forEach((x) => { if (x.categoryId === id) x.categoryId = targetId; });
  }
  // Zuweisungen der Kategorie fallen weg: der Rest geht zurück in «Zu verteilen»
  for (const m of Object.keys(s.budgets)) { delete s.budgets[m][id]; if (!Object.keys(s.budgets[m]).length) delete s.budgets[m]; }
  s.settings.favorites = (s.settings.favorites || []).filter((f) => f !== id);
  s.categories = s.categories.filter((c) => c.id !== id);
}
/**
 * Monat aus dem Vormonat füllen. mode 'assigned': Zuweisungen des Vormonats; 'spent': die effektiven Ausgaben des Vormonats
 * (nur Kategorien mit Ausgaben, Rückerstattungen werden verrechnet). Bestehende Zuweisungen des Monats werden ersetzt.
 * Gibt die Anzahl gefüllter Kategorien zurück.
 */
export function copyFromPreviousMonth(s, month, mode) {
  const prev = addMonths(month, -1);
  const v = monthView(s, prev);
  const next = {};
  for (const c of s.categories) {
    const amt = mode === 'spent' ? Math.max(0, -(v.activity[c.id] || 0)) : (v.assigned[c.id] || 0);
    if (amt > 0) next[c.id] = amt;
  }
  s.budgets[month] = next;
  return Object.keys(next).length;
}
/** Vormonat je Kategorie: Zugewiesen, Aktivität (Ausgaben negativ), Verfügbar. Nur Kategorien mit irgendeiner Zahl. */
export function previousMonthRows(s, month) {
  const v = monthView(s, addMonths(month, -1));
  return s.categories.map((c) => ({ id: c.id, name: c.name, assigned: v.assigned[c.id] || 0, activity: v.activity[c.id] || 0, available: v.available[c.id] || 0 }))
    .filter((r) => r.assigned || r.activity || r.available);
}
/** Gewählte Kategorien aus dem Vormonat übernehmen (mode 'assigned' | 'spent'); nur diese werden im Monat ersetzt. */
export function applyPreviousMonth(s, month, mode, ids) {
  const rows = previousMonthRows(s, month), pick = new Set(ids);
  const next = {};
  for (const r of rows) {
    if (!pick.has(r.id)) continue;
    const amt = mode === 'spent' ? Math.max(0, -r.activity) : r.assigned;
    if (amt > 0) next[r.id] = amt;
  }
  s.budgets[month] = Object.assign({}, s.budgets[month] || {});
  for (const r of rows) if (pick.has(r.id)) delete s.budgets[month][r.id];
  Object.assign(s.budgets[month], next);
  return Object.keys(next).length;
}
/** Zukünftige (nach `today`) Buchungen und Vorlagen mit gleichem Empfänger in der alten Kategorie. */
export function futureMatches(s, { payee, categoryId, today }) {
  const p = String(payee || '').trim().toLowerCase();
  if (!p || !categoryId) return { txns: [], scheduled: [] };
  return {
    txns: s.transactions.filter((t) => t.date > today && !t.transferTxnId && !t.splits && t.categoryId === categoryId && t.payee.trim().toLowerCase() === p),
    scheduled: s.scheduled.filter((x) => !x.toAccountId && x.categoryId === categoryId && x.payee.trim().toLowerCase() === p)
  };
}
export function applyCategoryToFuture(s, { payee, fromCategoryId, toCategoryId, today }) {
  if (!getCategory(s, toCategoryId) && !isIncome(toCategoryId)) throw new Error('Kategorie nicht gefunden.');
  const m = futureMatches(s, { payee, categoryId: fromCategoryId, today });
  m.txns.forEach((t) => { t.categoryId = toCategoryId; });
  m.scheduled.forEach((x) => { x.categoryId = toCategoryId; });
  return m.txns.length + m.scheduled.length;
}
/**
 * Zuweisung eines Monats setzen. scope 'month': nur dieser Monat (eine laufende Automatik bleibt, dieser Monat wird bei 0 übersprungen);
 * 'always': dieser Monat und alle kommenden Monate (Automatik ab diesem Monat, schon vorhandene spätere Monate werden überschrieben);
 * 'stop': nur dieser Monat und die Automatik beenden.
 */
export function setAssignedScoped(s, month, catId, cents, scope, through) {
  const c = getCategory(s, catId);
  if (!c) throw new Error('Kategorie nicht gefunden.');
  setAssigned(s, month, catId, cents);
  const auto = c.autoAssign;
  if (scope === 'always') {
    if (cents <= 0) throw new Error('Für «immer» bitte einen Betrag grösser als 0 eingeben.');
    c.autoAssign = { amount: cents, from: month, skip: [] };
    for (const m of monthRange(addMonths(month, 1), through > month ? through : month)) if (m > month) setAssigned(s, m, catId, cents);
  } else if (scope === 'stop') {
    delete c.autoAssign;
  } else if (auto) {
    auto.skip = (auto.skip || []).filter((m) => m !== month);
    if (cents === 0 && month >= auto.from) auto.skip.push(month);
  }
}
/** Gibt es Monate bis `through`, in denen eine Automatik noch nicht eingetragen ist? */
export function recurringPending(s, through) {
  return s.categories.some((c) => c.autoAssign && monthRange(c.autoAssign.from, through).some((m) => !(s.budgets[m] && catHas(s.budgets[m], c.id)) && !(c.autoAssign.skip || []).includes(m)));
}
const catHas = (m, id) => Object.prototype.hasOwnProperty.call(m, id);
/** Automatische Zuweisungen in alle Monate bis `through` eintragen, die noch keinen Eintrag haben. */
export function applyRecurring(s, through) {
  let n = 0;
  for (const c of s.categories) {
    const a = c.autoAssign; if (!a || a.from > through) continue;
    for (const m of monthRange(a.from, through)) {
      if ((a.skip || []).includes(m) || (s.budgets[m] && catHas(s.budgets[m], c.id))) continue;
      setAssigned(s, m, c.id, a.amount); n++;
    }
  }
  return n;
}
export function deleteGroup(s, id) {
  if (s.categories.some((c) => c.groupId === id)) throw new Error('Die Gruppe enthält noch Kategorien.');
  s.groups = s.groups.filter((g) => g.id !== id);
}

// ---------------------------------------------------------------- Buchungen
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkSplits(s, account, amount, splits) {
  if (!splits) return null;
  if (!Array.isArray(splits) || splits.length < 2) throw new Error('Ein Split braucht mindestens zwei Zeilen.');
  let sum = 0;
  const out = splits.map((p) => {
    if (!Number.isInteger(p.amount)) throw new Error('Ungültiger Betrag im Split.');
    if (account.onBudget && !p.categoryId) throw new Error('Jede Split-Zeile braucht eine Kategorie.');
    if (p.categoryId && !isIncome(p.categoryId) && !getCategory(s, p.categoryId)) throw new Error('Kategorie im Split nicht gefunden.');
    sum += p.amount;
    return { categoryId: p.categoryId || null, amount: p.amount, memo: p.memo || '' };
  });
  if (sum !== amount) throw new Error('Die Split-Beträge ergeben nicht den Gesamtbetrag.');
  return out;
}

function checkTxnBasics(s, { accountId, date, amount }) {
  const account = getAccount(s, accountId);
  if (!account) throw new Error('Bitte ein Konto wählen.');
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  if (!Number.isInteger(amount)) throw new Error('Ungültiger Betrag.');
  if (amount === 0) throw new Error('Der Betrag darf nicht 0 sein.');
  return account;
}

/** Normale Buchung (Ausgabe negativ, Einnahme positiv). Auf Budget-Konten ist eine Kategorie Pflicht (oder Split). */
export function addTransaction(s, { accountId, date, payee = '', categoryId = null, memo = '', amount, splits = null, kind = 'normal', cleared = false, sub = '' }) {
  const account = checkTxnBasics(s, { accountId, date, amount });
  const sp = checkSplits(s, account, amount, splits);
  if (account.onBudget && !sp) {
    if (!categoryId) throw new Error('Bitte eine Kategorie wählen.');
    if (!isIncome(categoryId) && !getCategory(s, categoryId)) throw new Error('Kategorie nicht gefunden.');
  }
  const t = {
    id: uid(), accountId, date, payee: String(payee || '').trim(),
    categoryId: account.onBudget && !sp ? categoryId : null,
    memo: String(memo || '').trim(), amount, splits: sp,
    transferAccountId: null, transferTxnId: null, kind
  };
  if (sub && t.categoryId && !t.splits && getSubs(s, t.categoryId).includes(sub)) t.sub = sub;
  if (cleared) t.cleared = true;   // nur gesetzt, wenn abgeglichen: ältere Stände bleiben unverändert
  s.transactions.push(t);
  return t;
}

/** Startsaldo eines Kontos (Einnahme, wenn das Konto im Budget ist). */
export function addStartBalance(s, accountId, amount, date) {
  if (!amount) return null;
  const account = getAccount(s, accountId);
  return addTransaction(s, { accountId, date, payee: 'Startsaldo', categoryId: account.onBudget ? INCOME : null, amount, kind: 'start' });
}

/**
 * Überweisung: zwei verknüpfte Buchungen. Sind beide Konten im Budget, gibt es keine Kategorie.
 * Liegt ein Konto ausserhalb des Budgets, braucht die Budget-Seite eine Kategorie (wie bei YNAB: das Geld verlässt das Budget).
 */
export function addTransfer(s, { fromAccountId, toAccountId, date, amount, memo = '', categoryId = null }) {
  if (fromAccountId === toAccountId) throw new Error('Von und Nach müssen verschiedene Konten sein.');
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Bitte einen Betrag grösser als 0 eingeben.');
  const from = getAccount(s, fromAccountId), to = getAccount(s, toAccountId);
  if (!from || !to) throw new Error('Konto nicht gefunden.');
  if (!DATE_RE.test(date || '')) throw new Error('Ungültiges Datum.');
  const cross = from.onBudget !== to.onBudget;
  if (cross) {
    if (!categoryId) throw new Error('Bei einer Überweisung aus dem oder ins Budget braucht es eine Kategorie.');
    if (!isIncome(categoryId) && !getCategory(s, categoryId)) throw new Error('Kategorie nicht gefunden.');
  }
  const mk = (account, other, amt, cat) => ({
    id: uid(), accountId: account.id, date, payee: 'Überweisung: ' + other.name,
    categoryId: cross && account.onBudget ? cat : null, memo: String(memo || '').trim(), amount: amt, splits: null,
    transferAccountId: other.id, transferTxnId: null, kind: 'normal'
  });
  const a = mk(from, to, -amount, categoryId), b = mk(to, from, amount, categoryId);
  a.transferTxnId = b.id; b.transferTxnId = a.id;
  s.transactions.push(a, b);
  return [a, b];
}

/** Buchung ändern. Bei Überweisungen wird die Gegenbuchung mitgeführt. patch: date, payee, categoryId, memo, amount, splits, accountId. */
export function updateTransaction(s, id, patch) {
  const t = getTxn(s, id);
  if (!t) throw new Error('Buchung nicht gefunden.');
  if (t.transferTxnId) {
    const o = getTxn(s, t.transferTxnId);
    const next = {
      date: patch.date ?? t.date, amount: patch.amount ?? t.amount, memo: patch.memo ?? t.memo,
      accountId: patch.accountId ?? t.accountId
    };
    if (!DATE_RE.test(next.date)) throw new Error('Ungültiges Datum.');
    if (!Number.isInteger(next.amount) || next.amount === 0) throw new Error('Ungültiger Betrag.');
    if (next.accountId === o.accountId) throw new Error('Von und Nach müssen verschiedene Konten sein.');
    const acc = getAccount(s, next.accountId), oacc = getAccount(s, o.accountId);
    if (!acc) throw new Error('Konto nicht gefunden.');
    const cross = acc.onBudget !== oacc.onBudget;
    const cat = cross ? ('categoryId' in patch ? patch.categoryId : (t.categoryId || o.categoryId)) : null;
    if (cross && !cat) throw new Error('Bei einer Überweisung aus dem oder ins Budget braucht es eine Kategorie.');
    t.date = o.date = next.date; t.memo = o.memo = next.memo;
    t.amount = next.amount; o.amount = -next.amount;
    t.accountId = next.accountId;
    t.transferAccountId = oacc.id; o.transferAccountId = acc.id;
    t.payee = 'Überweisung: ' + oacc.name; o.payee = 'Überweisung: ' + acc.name;
    t.categoryId = acc.onBudget && cross ? cat : null;
    o.categoryId = oacc.onBudget && cross ? cat : null;
    return t;
  }
  const next = {
    accountId: patch.accountId ?? t.accountId, date: patch.date ?? t.date, amount: patch.amount ?? t.amount,
    splits: 'splits' in patch ? patch.splits : t.splits, categoryId: 'categoryId' in patch ? patch.categoryId : t.categoryId
  };
  const account = checkTxnBasics(s, next);
  const sp = checkSplits(s, account, next.amount, next.splits);
  if (account.onBudget && !sp) {
    if (!next.categoryId) throw new Error('Bitte eine Kategorie wählen.');
    if (!isIncome(next.categoryId) && !getCategory(s, next.categoryId)) throw new Error('Kategorie nicht gefunden.');
  }
  t.accountId = next.accountId; t.date = next.date; t.amount = next.amount; t.splits = sp;
  t.categoryId = account.onBudget && !sp ? next.categoryId : null;
  if ('payee' in patch) t.payee = String(patch.payee || '').trim();
  if ('memo' in patch) t.memo = String(patch.memo || '').trim();
  if ('cleared' in patch) { if (patch.cleared) t.cleared = true; else delete t.cleared; }
  // Unterpunkt nur, wenn er zur (neuen) Kategorie passt; bei Kategoriewechsel oder Split fällt er weg
  const subWanted = 'sub' in patch ? patch.sub : t.sub;
  if (subWanted && t.categoryId && !t.splits && getSubs(s, t.categoryId).includes(subWanted)) t.sub = subWanted; else delete t.sub;
  return t;
}

/** «Abgeglichen» (stimmt mit dem Kontoauszug): Haken pro Buchung. */
export function setCleared(s, ids, value) {
  const set = new Set(ids);
  for (const t of s.transactions) if (set.has(t.id)) { if (value) t.cleared = true; else delete t.cleared; }
}
/** Summe der abgeglichenen Buchungen eines Kontos (nur bis heute) und Anzahl und Summe der noch offenen. */
export function reconcileInfo(s, accountId, today) {
  let cleared = 0, open = 0, openCount = 0;
  for (const t of s.transactions) {
    if (t.accountId !== accountId || t.date > today) continue;
    if (t.cleared) cleared += t.amount; else { open += t.amount; openCount++; }
  }
  return { cleared, open, openCount, total: cleared + open };
}

/** Kategorie «Nicht erfasst» für Korrekturbuchungen (wird in der Gruppe «Korrekturen» angelegt, falls es sie nicht gibt). */
export const UNRECORDED = 'Nicht erfasst';
export function unrecordedCategory(s) {
  const f = s.categories.find((c) => c.name === UNRECORDED);
  if (f) return f;
  const g = s.groups.find((x) => x.name === 'Korrekturen') || addGroup(s, 'Korrekturen');
  return addCategory(s, g.id, UNRECORDED);
}
/**
 * Alte Korrekturbuchungen («Korrektur Kontostand») aus der Kategorie «Nicht erfasst» nach «Zu verteilen» verschieben.
 * Keine Buchung wird gelöscht oder im Betrag geändert, nur die Kategorie wechselt. Gibt { count, sum } zurück.
 */
export function movedCorrectionsPreview(s) {
  const f = s.categories.find((c) => c.name === UNRECORDED);
  const list = f ? s.transactions.filter((t) => t.categoryId === f.id && !t.splits && t.payee === 'Korrektur Kontostand') : [];
  return { list, count: list.length, sum: list.reduce((n, t) => n + t.amount, 0) };
}
export function moveCorrectionsToIncome(s) {
  const { list, count, sum } = movedCorrectionsPreview(s);
  for (const t of list) t.categoryId = INCOME;
  return { count, sum };
}
/** Merkt, wann ein Konto zuletzt mit der Bank abgeglichen wurde (für die Erinnerung). */
export function markReconciled(s, accountId, date) {
  s.settings.reconciledAt = Object.assign({}, s.settings.reconciledAt, { [accountId]: date });
}
/**
 * Kontostand korrigieren: «Das ist jetzt der echte Stand.» Bucht die Differenz zwischen dem echten Stand und dem gebuchten Stand (bis heute)
 * als Buchung «Korrektur Kontostand». Auf Budget-Konten mit Kategorie (Vorgabe «Nicht erfasst»), damit das Budget stimmt. Rückgängig wie jede Buchung.
 */
export function correctBalance(s, accountId, realBalance, date, categoryId = null) {
  const account = getAccount(s, accountId);
  if (!account) throw new Error('Konto nicht gefunden.');
  if (!Number.isInteger(realBalance)) throw new Error('Ungültiger Kontostand.');
  const before = accountBalance(s, accountId, date);
  const diff = realBalance - before;
  if (diff === 0) throw new Error('Der Kontostand stimmt schon, es gibt nichts zu korrigieren.');
  let cat = categoryId;
  if (account.onBudget && !cat) cat = INCOME;   // Mehr Geld da = mehr «Zu verteilen», fehlt Geld = weniger «Zu verteilen» (wie eine Einnahme/Ausgabe ohne Kategorie)
  const t = addTransaction(s, { accountId, date, payee: 'Korrektur Kontostand', categoryId: account.onBudget ? cat : null, memo: 'Kontostand korrigiert (gebucht ' + (before / 100).toFixed(2) + ', echt ' + (realBalance / 100).toFixed(2) + ')', amount: diff, cleared: true });
  markReconciled(s, accountId, date);
  return t;
}
/** Konten, bei denen der letzte Abgleich länger her ist als eingestellt (Vorgabe 6 Monate, 0 = Erinnerung aus). Gibt [{account, since}] zurück. */
export function reconcileDue(s, today) {
  const n = s.settings.reconcileMonths == null ? 6 : Number(s.settings.reconcileMonths);
  if (!(n > 0)) return [];
  const out = [];
  for (const a of s.accounts) {
    if (a.closed) continue;
    const dates = s.transactions.filter((t) => t.accountId === a.id).map((t) => t.date);
    if (!dates.length) continue;
    const since = (s.settings.reconciledAt && s.settings.reconciledAt[a.id]) || dates.reduce((m, d) => (d < m ? d : m));
    if (addMonthsToDate(since, n) <= today) out.push({ account: a, since });
  }
  return out;
}

/** Löscht die Buchung (bei Überweisungen beide Seiten). */
export function deleteTransaction(s, id) {
  const t = getTxn(s, id);
  if (!t) return;
  const ids = new Set([id]);
  if (t.transferTxnId) ids.add(t.transferTxnId);
  s.transactions = s.transactions.filter((x) => !ids.has(x.id));
}

// ---------------------------------------------------------------- Budget (Zuweisungen)
export function getAssigned(s, month, catId) { return (s.budgets[month] && s.budgets[month][catId]) || 0; }
export function setAssigned(s, month, catId, cents) {
  if (!Number.isInteger(cents)) throw new Error('Ungültiger Betrag.');
  if (!getCategory(s, catId)) throw new Error('Kategorie nicht gefunden.');
  const m = s.budgets[month] || (s.budgets[month] = {});
  if (cents === 0) delete m[catId]; else m[catId] = cents;
  if (!Object.keys(m).length) delete s.budgets[month];
}
/** Geld von Kategorie A nach B verschieben (Zuweisungen im Monat anpassen). «Zu verteilen» bleibt unverändert. */
export function moveMoney(s, month, fromId, toId, cents) {
  if (!Number.isInteger(cents) || cents <= 0) throw new Error('Bitte einen Betrag grösser als 0 eingeben.');
  if (fromId === toId) throw new Error('Von und Nach müssen verschieden sein.');
  setAssigned(s, month, fromId, getAssigned(s, month, fromId) - cents);
  setAssigned(s, month, toId, getAssigned(s, month, toId) + cents);
}

/**
 * «Verfügbar» einer Kategorie direkt auf einen neuen Betrag setzen: Die Zuteilung des Monats ändert sich um genau die Differenz.
 * Kontostände und Buchungen bleiben unverändert. Gibt { diff, toAssignAfter } zurück (toAssignAfter < 0 = Warnung nötig).
 */
export function previewSetAvailable(s, month, catId, newAvail) {
  const v = monthView(s, month);
  const diff = newAvail - (v.available[catId] || 0);
  return { diff, toAssignAfter: v.toAssign - diff };
}
export function setAvailable(s, month, catId, newAvail) {
  if (!Number.isInteger(newAvail)) throw new Error('Ungültiger Betrag.');
  const { diff } = previewSetAvailable(s, month, catId, newAvail);
  if (diff !== 0) setAssigned(s, month, catId, getAssigned(s, month, catId) + diff);
  return diff;
}

// ---------------------------------------------------------------- Berechnung
/**
 * Berechnet für alle Monate bis und mit `upTo` (aus Rohdaten):
 *   assigned, activity, available (je Kategorie), income, toAssign (Zu verteilen, kumuliert).
 * Verfügbar = Verfügbar Vormonat + Zugewiesen + Aktivität. Ein Minus wird NICHT auf 0 gesetzt, sondern mitgenommen.
 * Zu verteilen = alle Einnahmen (bis und mit Monat) minus alle Zuweisungen (bis und mit Monat).
 */
export function computeBudget(s, upTo) {
  const onBudget = new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));
  const activity = {}, income = {};
  let first = upTo;
  const note = (m) => { if (m < first) first = m; };
  for (const t of s.transactions) {
    if (!onBudget.has(t.accountId)) continue;
    const m = monthOf(t.date);
    note(m);
    const lines = t.splits ? t.splits : [{ categoryId: t.categoryId, amount: t.amount }];
    for (const p of lines) {
      if (!p.categoryId) continue;                       // Überweisung zwischen Budget-Konten
      if (isIncome(p.categoryId)) { const im = p.categoryId === PAYCHECK ? addMonths(m, 1) : m; income[im] = (income[im] || 0) + p.amount; }
      else { const a = activity[m] || (activity[m] = {}); a[p.categoryId] = (a[p.categoryId] || 0) + p.amount; }
    }
  }
  for (const m of Object.keys(s.budgets)) note(m);
  const result = {};
  const avail = {};
  let cumIncome = 0, cumAssigned = 0;
  for (const m of monthRange(first, upTo)) {
    const assigned = s.budgets[m] || {};
    const act = activity[m] || {};
    const ids = new Set([...Object.keys(avail), ...Object.keys(assigned), ...Object.keys(act)]);
    const available = {};
    for (const id of ids) available[id] = (avail[id] || 0) + (assigned[id] || 0) + (act[id] || 0);
    Object.assign(avail, available);
    const inc = income[m] || 0;
    let asg = 0; for (const id in assigned) asg += assigned[id];
    cumIncome += inc; cumAssigned += asg;
    result[m] = { assigned: { ...assigned }, activity: { ...act }, available, income: inc, totalAssigned: asg, toAssign: cumIncome - cumAssigned };
  }
  const assignedLater = Object.keys(s.budgets).filter((m) => m > upTo).reduce((n, m) => n + Object.values(s.budgets[m]).reduce((a, b) => a + b, 0), 0);
  return { months: result, first, assignedLater };
}

/** Ein Monat auf einen Blick, auch wenn es vor dem ersten Monat mit Daten liegt (alles 0). */
export function monthView(s, month) {
  const r = computeBudget(s, month);
  const m = r.months[month] || { assigned: {}, activity: {}, available: {}, income: 0, totalAssigned: 0, toAssign: 0 };
  return { ...m, assignedLater: r.assignedLater, first: r.first };
}

/** Summe aller Kontosalden von Budget-Konten (zur Kontrolle: = Zu verteilen + Summe Verfügbar). */
export function budgetAccountsTotal(s) {
  const ids = new Set(s.accounts.filter((a) => a.onBudget).map((a) => a.id));
  return s.transactions.filter((t) => ids.has(t.accountId)).reduce((n, t) => n + t.amount, 0);
}

/** Frühester Monat mit Daten (oder aktueller Monat). */
export function firstMonth(s, fallback) {
  let f = fallback;
  for (const t of s.transactions) { const m = monthOf(t.date); if (m < f) f = m; }
  for (const m of Object.keys(s.budgets)) if (m < f) f = m;
  return f;
}

// ---------------------------------------------------------------- Prüfung beim Import
/** Prüft ein importiertes Dokument und gibt Fehler (Text) zurück oder null. */
export function validateDocument(doc) {
  if (!doc || typeof doc !== 'object') return 'Keine gültige Datei.';
  const d = doc.data || doc;
  if (doc.app && doc.app !== 'budget') return 'Das ist keine Sicherung dieser Budget-App.';
  if (!Array.isArray(d.accounts) || !Array.isArray(d.categories) || !Array.isArray(d.transactions) || !Array.isArray(d.groups)) return 'Die Datei hat nicht das erwartete Format.';
  if ((doc.schema || d.schema || 1) > SCHEMA_VERSION) return 'Die Datei stammt von einer neueren Version der App. Bitte die App aktualisieren.';
  const ids = new Set(d.transactions.map((t) => t.id));
  for (const t of d.transactions) {
    if (!Number.isInteger(t.amount)) return 'Ungültiger Betrag in einer Buchung.';
    if (!DATE_RE.test(t.date || '')) return 'Ungültiges Datum in einer Buchung.';
    if (!d.accounts.some((a) => a.id === t.accountId)) return 'Eine Buchung verweist auf ein unbekanntes Konto.';
    if (t.transferTxnId && !ids.has(t.transferTxnId)) return 'Eine Überweisung hat keine Gegenbuchung.';
    if (t.splits && t.splits.reduce((n, p) => n + p.amount, 0) !== t.amount) return 'Ein Split stimmt nicht mit dem Betrag überein.';
  }
  for (const m of Object.values(d.budgets || {})) for (const v of Object.values(m)) if (!Number.isInteger(v)) return 'Ungültige Zuweisung im Budget.';
  for (const c of d.categories) if (c.goal != null && !validGoal(c.goal)) return 'Ungültiges Sparziel in einer Kategorie.';
  for (const x of d.scheduled || []) {
    if (!x || !Number.isInteger(x.amount) || x.amount === 0) return 'Ungültiger Betrag in einer geplanten Buchung.';
    if (!DATE_RE.test(x.nextDate || '')) return 'Ungültiges Datum in einer geplanten Buchung.';
    if (!d.accounts.some((a) => a.id === x.accountId)) return 'Eine geplante Buchung verweist auf ein unbekanntes Konto.';
  }
  return null;
}

export { addMonths };

// ---------------------------------------------------------------- Kategorie zum Empfänger lernen
/** Empfänger vergleichbar machen: klein, ohne Akzente, ohne Ziffern und Satzzeichen («MIGROS ZUERICH 4382» ≈ «Migros Zürich»). */
export const payeeKey = (p) => String(p || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0-9#*.,;:/\\()_+-]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Kategorie-Vorschlag aus den eigenen Buchungen und Vorlagen. type 'out' (Ausgabe) oder 'in' (Einnahme).
 * Gleicher Empfänger zählt 3, gleiches Anfangswort (ab 4 Zeichen) oder Wortanfang 2/1. Gewinnt die Kategorie mit der höchsten Summe, bei Gleichstand die jüngste.
 * Gibt {categoryId, count, exact} oder null zurück.
 */
export function suggestCategory(s, payee, { type = 'out' } = {}) {
  const key = payeeKey(payee);
  if (key.length < 2) return null;
  const first = key.split(' ')[0];
  const score = new Map();
  let count = 0, exact = false;
  const rows = [];
  for (const t of s.transactions) {
    if (t.transferTxnId || t.splits || !t.categoryId || !t.payee) continue;
    if (type === 'out' ? !(t.amount < 0 && !isIncome(t.categoryId)) : !(t.amount > 0 && isIncome(t.categoryId))) continue;
    rows.push({ payee: t.payee, categoryId: t.categoryId, date: t.date });
  }
  for (const x of s.scheduled) {
    if (x.toAccountId || !x.categoryId || !x.payee) continue;
    if ((type === 'out') === isIncome(x.categoryId)) continue;
    rows.push({ payee: x.payee, categoryId: x.categoryId, date: x.nextDate || '' });
  }
  for (const r of rows) {
    const k = payeeKey(r.payee); if (!k) continue;
    let w = 0;
    if (k === key) w = 3;
    else if (Math.min(k.length, key.length) >= 3 && (k.startsWith(key + ' ') || key.startsWith(k + ' '))) w = 2;
    else if (first.length >= 4 && k.split(' ')[0] === first) w = 1;
    if (!w) continue;
    if (w === 3) exact = true;
    count++;
    const e = score.get(r.categoryId) || { sum: 0, last: '' };
    e.sum += w; if (r.date > e.last) e.last = r.date;
    score.set(r.categoryId, e);
  }
  let best = null;
  for (const [id, e] of score) if (!best || e.sum > best.sum || (e.sum === best.sum && e.last > best.last)) best = { id, ...e };
  return best ? { categoryId: best.id, count, exact } : null;
}
