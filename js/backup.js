// Unterschiede zwischen dem aktuellen Stand und einer Sicherung, einzeln übernehmbar.
// Reine Funktionen (ohne DOM), damit sie testbar sind.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byId = (arr) => new Map(arr.map((x) => [x.id, x]));

/**
 * Liste der Unterschiede. op: 'restore' (nur in der Sicherung: wiederherstellen), 'remove' (nur jetzt: entfernen),
 * 'change' (beide, aber verschieden: auf den Stand der Sicherung zurücksetzen).
 * Eintrag: {key, kind: 'tx'|'account'|'group'|'category'|'budget', op, id, label, detail}
 */
export function diffStates(cur, bak) {
  const out = [];
  const catName = (s, id) => { const c = (s.categories || []).find((x) => x.id === id); return c ? c.name : ''; };
  const acctName = (s, id) => { const a = (s.accounts || []).find((x) => x.id === id); return a ? a.name : '?'; };
  const simple = (kind, label) => (curArr, bakArr) => {
    const c = byId(curArr || []), b = byId(bakArr || []);
    for (const [id, x] of b) { if (!c.has(id)) out.push({ key: kind + ':' + id, kind, op: 'restore', id, label: label(x), detail: '' }); else if (!same(c.get(id), x)) out.push({ key: kind + ':' + id, kind, op: 'change', id, label: label(x), detail: '' }); }
    for (const [id, x] of c) if (!b.has(id)) out.push({ key: kind + ':' + id, kind, op: 'remove', id, label: label(x), detail: '' });
  };
  simple('account', (x) => 'Konto «' + x.name + '»')(cur.accounts, bak.accounts);
  simple('group', (x) => 'Gruppe «' + x.name + '»')(cur.groups, bak.groups);
  simple('category', (x) => 'Kategorie «' + x.name + '»')(cur.categories, bak.categories);
  simple('depot', (x) => 'Depot «' + x.name + '»')(cur.depots, bak.depots);
  simple('asset', (x) => 'Vermögensposten «' + x.name + '»')(cur.assets, bak.assets);
  const c = byId(cur.transactions || []), b = byId(bak.transactions || []);
  const txLabel = (s, t) => ({ label: t.date + ' · ' + (t.payee || '(ohne Empfänger)'), detail: (t.amount / 100).toFixed(2) + ' · ' + (acctName(s, t.accountId)) + (t.categoryId ? ' · ' + catName(s, t.categoryId) : '') });
  for (const [id, t] of b) {
    if (!c.has(id)) out.push({ key: 'tx:' + id, kind: 'tx', op: 'restore', id, ...txLabel(bak, t) });
    else if (!same(c.get(id), t)) out.push({ key: 'tx:' + id, kind: 'tx', op: 'change', id, ...txLabel(bak, t) });
  }
  for (const [id, t] of c) if (!b.has(id)) out.push({ key: 'tx:' + id, kind: 'tx', op: 'remove', id, ...txLabel(cur, t) });
  const months = new Set([...Object.keys(cur.budgets || {}), ...Object.keys(bak.budgets || {})]);
  for (const m of [...months].sort()) {
    const x = (cur.budgets || {})[m] || {}, y = (bak.budgets || {})[m] || {};
    if (!same(x, y)) out.push({ key: 'budget:' + m, kind: 'budget', op: 'change', id: m, label: 'Budget ' + m, detail: '' });
  }
  return out;
}

/** Kurzer Text zu einer Änderung (changes = diffStates(nachher, vorher)): «Buchung «Migros» (12.50) hinzugefügt». */
export function describeChange(changes) {
  if (!changes || !changes.length) return 'Einstellungen oder Plan geändert';
  const d = changes[0];
  const verb = d.op === 'remove' ? 'hinzugefügt' : d.op === 'restore' ? 'gelöscht' : 'geändert';
  let what;
  if (d.kind === 'tx') {
    const payee = String(d.label || '').split(' · ').slice(1).join(' · ') || '(ohne Empfänger)';
    const amt = String(d.detail || '').split(' · ')[0];
    what = 'Buchung «' + payee + '»' + (amt ? ' (' + amt + ')' : '');
  } else what = d.label;
  return what + ' ' + verb + (changes.length > 1 ? ' (+' + (changes.length - 1) + ' weitere)' : '');
}

/** Gewählte Unterschiede (Schlüssel) in `cur` übernehmen. Gibt die Zahl der angewendeten Punkte zurück. */
export function applyDiff(cur, bak, keys) {
  const pick = new Set(keys);
  const items = diffStates(cur, bak).filter((d) => pick.has(d.key));
  const bakTx = byId(bak.transactions || []);
  let n = 0;
  const put = (arr, id, src) => { const i = arr.findIndex((x) => x.id === id); const copy = JSON.parse(JSON.stringify(src)); if (i >= 0) arr[i] = copy; else arr.push(copy); };
  const ensure = (kind, id) => {
    const arr = kind === 'account' ? 'accounts' : kind === 'group' ? 'groups' : 'categories';
    const src = (bak[arr] || []).find((x) => x.id === id);
    if (src && !cur[arr].some((x) => x.id === id)) cur[arr].push(JSON.parse(JSON.stringify(src)));
  };
  for (const kind of ['account', 'group', 'category']) {
    const arr = kind === 'account' ? 'accounts' : kind === 'group' ? 'groups' : 'categories';
    for (const d of items.filter((x) => x.kind === kind)) {
      if (d.op === 'remove') {
        const used = kind === 'account' ? cur.transactions.some((t) => t.accountId === d.id)
          : kind === 'category' ? cur.transactions.some((t) => t.categoryId === d.id || (t.splits || []).some((p) => p.categoryId === d.id)) || cur.scheduled.some((x) => x.categoryId === d.id)
          : cur.categories.some((c) => c.groupId === d.id);
        if (used) continue;
        cur[arr] = cur[arr].filter((x) => x.id !== d.id);
      } else put(cur[arr], d.id, (bak[arr] || []).find((x) => x.id === d.id));
      n++;
    }
  }
  for (const d of items.filter((x) => x.kind === 'asset')) {
    cur.assets = cur.assets || [];
    if (d.op === 'remove') cur.assets = cur.assets.filter((x) => x.id !== d.id);
    else put(cur.assets, d.id, (bak.assets || []).find((x) => x.id === d.id));
    n++;
  }
  for (const d of items.filter((x) => x.kind === 'depot')) {
    cur.depots = cur.depots || [];
    if (d.op === 'remove') cur.depots = cur.depots.filter((x) => x.id !== d.id);
    else put(cur.depots, d.id, (bak.depots || []).find((x) => x.id === d.id));
    n++;
  }
  for (const d of items.filter((x) => x.kind === 'tx')) {
    if (d.op === 'remove') {
      const t = cur.transactions.find((x) => x.id === d.id);
      if (!t) continue;
      cur.transactions = cur.transactions.filter((x) => x.id !== d.id && x.id !== t.transferTxnId);
    } else {
      const src = bakTx.get(d.id);
      ensure('account', src.accountId);
      if (src.categoryId) ensure('category', src.categoryId);
      for (const p of src.splits || []) if (p.categoryId) ensure('category', p.categoryId);
      for (const cid of [src.categoryId, ...(src.splits || []).map((p) => p.categoryId)]) {
        const c = (cur.categories || []).find((x) => x.id === cid);
        if (c) ensure('group', c.groupId);
      }
      put(cur.transactions, d.id, src);
      if (src.transferTxnId && bakTx.has(src.transferTxnId)) {
        const o = bakTx.get(src.transferTxnId);
        ensure('account', o.accountId);
        put(cur.transactions, o.id, o);
      }
    }
    n++;
  }
  for (const d of items.filter((x) => x.kind === 'budget')) {
    const y = (bak.budgets || {})[d.id];
    if (y) cur.budgets[d.id] = JSON.parse(JSON.stringify(y)); else delete cur.budgets[d.id];
    n++;
  }
  return n;
}
