// Standard-Kategorien (Schweiz) und Demo-Daten.
import { emptyState, addAccount, addGroup, addCategory, addStartBalance, addTransaction, addTransfer, setAssigned, INCOME } from './model.js';
import { addMonths } from './format.js';

export const DEFAULT_CATEGORIES = [
  ['Wohnen', ['Miete', 'Nebenkosten', 'Strom']],
  ['Versicherungen', ['Krankenkasse', 'Hausrat', 'Haftpflicht']],
  ['Steuern', ['Steuern']],
  ['Mobilität', ['ÖV / Auto', 'Benzin', 'Parkplatz']],
  ['Essen', ['Lebensmittel', 'Restaurant']],
  ['Freizeit', ['Freizeit', 'Abos']],
  ['Gesundheit', ['Arzt / Apotheke', 'Zahnarzt']],
  ['Grosse seltene Ausgaben', ['Ferien', 'Geschenke', 'Auto-Service']],
  ['Sparen', ['Notgroschen']]
];

/** Fügt die Standard-Kategorien hinzu (nur wo noch keine Gruppe mit dem Namen existiert). */
export function addDefaultCategories(s) {
  for (const [gname, cats] of DEFAULT_CATEGORIES) {
    if (s.groups.some((g) => g.name === gname)) continue;
    const g = addGroup(s, gname);
    for (const c of cats) addCategory(s, g.id, c);
  }
}

/** Demo-Daten rund um das Datum `today` (YYYY-MM-DD). Gibt einen frischen Zustand zurück. */
export function demoState(today) {
  const s = emptyState();
  addDefaultCategories(s);
  const cat = (n) => s.categories.find((c) => c.name === n).id;
  const giro = addAccount(s, { name: 'Privat', type: 'checking' });
  const spar = addAccount(s, { name: 'Sparen', type: 'savings' });
  const bar = addAccount(s, { name: 'Bargeld', type: 'cash' });
  const m0 = today.slice(0, 7);
  const first = addMonths(m0, -2);
  const d = (m, day) => m + '-' + String(day).padStart(2, '0');
  addStartBalance(s, giro.id, 450000, d(first, 1));
  addStartBalance(s, spar.id, 1200000, d(first, 1));
  addStartBalance(s, bar.id, 20000, d(first, 1));
  const plan = { 'Miete': 150000, 'Nebenkosten': 20000, 'Strom': 8000, 'Krankenkasse': 35000, 'Lebensmittel': 60000, 'Restaurant': 15000,
    'ÖV / Auto': 12000, 'Freizeit': 10000, 'Ferien': 20000, 'Notgroschen': 30000 };
  for (let i = 0; i <= 2; i++) {
    const m = addMonths(first, i);
    addTransaction(s, { accountId: giro.id, date: d(m, 25), payee: 'Arbeitgeber AG', categoryId: INCOME, amount: 620000 });
    for (const [n, v] of Object.entries(plan)) setAssigned(s, m, cat(n), v);
    addTransaction(s, { accountId: giro.id, date: d(m, 1), payee: 'Vermieter', categoryId: cat('Miete'), amount: -150000 });
    addTransaction(s, { accountId: giro.id, date: d(m, 3), payee: 'Krankenkasse', categoryId: cat('Krankenkasse'), amount: -35000 });
    addTransaction(s, { accountId: giro.id, date: d(m, 6), payee: 'Migros', categoryId: cat('Lebensmittel'), amount: -8420 });
    addTransaction(s, { accountId: giro.id, date: d(m, 13), payee: 'Coop', categoryId: cat('Lebensmittel'), amount: -11635 });
    addTransaction(s, { accountId: bar.id, date: d(m, 14), payee: 'Markt', categoryId: cat('Lebensmittel'), amount: -2350 });
    addTransaction(s, { accountId: giro.id, date: d(m, 17), payee: 'SBB', categoryId: cat('ÖV / Auto'), amount: -4600 });
    addTransaction(s, { accountId: giro.id, date: d(m, 20), payee: 'Restaurant Rössli', categoryId: cat('Restaurant'), amount: -7850 });
    addTransfer(s, { fromAccountId: giro.id, toAccountId: spar.id, date: d(m, 26), amount: 30000, memo: 'Sparen' });
  }
  // Überzogene Kategorie (Minus wird mitgenommen)
  addTransaction(s, { accountId: giro.id, date: d(addMonths(first, 1), 22), payee: 'Kino & Bar', categoryId: cat('Freizeit'), amount: -23000 });
  // Split
  addTransaction(s, { accountId: giro.id, date: d(addMonths(first, 2), 8), payee: 'Migros', amount: -12400,
    splits: [{ categoryId: cat('Lebensmittel'), amount: -9400 }, { categoryId: cat('Freizeit'), amount: -3000 }] });
  addTransfer(s, { fromAccountId: giro.id, toAccountId: bar.id, date: d(addMonths(first, 2), 9), amount: 10000, memo: 'Bargeld abgehoben' });
  s.settings.wizardDone = true;
  return s;
}
