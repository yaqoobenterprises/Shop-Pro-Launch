/* Shop Pro · double-entry engine
   Pure logic over a plain `state` object. No DOM. Every quick entry stores its `input`;
   its journal lines are derived from that input in date order, so edits stay balanced
   and payment splits (settle dues first, rest as advance) are always correct. */
SP.engine = (() => {
  const U = SP.util;

  const TYPES = {
    asset: { label: 'Assets', one: 'Asset', normal: 'dr', range: [1000, 1999] },
    liability: { label: 'Liabilities', one: 'Liability', normal: 'cr', range: [2000, 2999] },
    equity: { label: 'Equity', one: 'Equity', normal: 'cr', range: [3000, 3999] },
    income: { label: 'Income', one: 'Income', normal: 'cr', range: [4000, 4999] },
    expense: { label: 'Expenses', one: 'Expense', normal: 'dr', range: [5000, 5999] },
  };
  const TYPE_ORDER = ['asset', 'liability', 'equity', 'income', 'expense'];

  // Accounts every book has. Codes are stable and used by builders.
  const CORE = [
    { code: 1000, name: 'Cash in hand', type: 'asset', group: 'Cash & bank', bank: true, sys: 'cash' },
    { code: 1100, name: 'Receivables', type: 'asset', group: 'Receivables', control: 'customer', sys: 'ar' },
    { code: 1150, name: 'Supplier advances', type: 'asset', group: 'Advances paid', control: 'supplier', sys: 'supAdv' },
    { code: 2100, name: 'Payables', type: 'liability', group: 'Payables', control: 'supplier', sys: 'ap' },
    { code: 2150, name: 'Customer advances', type: 'liability', group: 'Advances received', control: 'customer', sys: 'custAdv' },
    { code: 2200, name: 'Loans', type: 'liability', group: 'Loans', control: 'lender', sys: 'loan' },
    { code: 3000, name: "Owner's capital", type: 'equity', group: 'Owner', sys: 'capital' },
    { code: 3100, name: "Owner's drawings", type: 'equity', group: 'Owner', normal: 'dr', sys: 'drawings' },
    { code: 3200, name: 'Profit account', type: 'equity', group: 'Owner', sys: 'profit' },
    { code: 1200, name: 'Inventory', type: 'asset', group: 'Stock', sys: 'inv' },
    { code: 5000, name: 'Cost of goods sold', type: 'expense', group: 'Cost of sales', sys: 'cogs' },
  ];
  const C = { cash: 1000, ar: 1100, supAdv: 1150, ap: 2100, custAdv: 2150, loan: 2200, capital: 3000, drawings: 3100, profit: 3200, inv: 1200, cogs: 5000 };

  const KINDS = {
    sale: { label: 'Sale', flow: 'in', icon: 'arrowIn' },
    expense: { label: 'Expense', flow: 'out', icon: 'arrowOut' },
    purchase: { label: 'Purchase', flow: 'out', icon: 'box' },
    adjust: { label: 'Stock adjustment', flow: 'move', icon: 'box' },
    receive: { label: 'Payment in', flow: 'in', icon: 'arrowIn' },
    pay: { label: 'Payment out', flow: 'out', icon: 'arrowOut' },
    transfer: { label: 'Transfer', flow: 'move', icon: 'swap' },
    ownerIn: { label: 'Capital in', flow: 'in', icon: 'plusCircle' },
    ownerOut: { label: 'Drawings', flow: 'out', icon: 'minusCircle' },
    loanIn: { label: 'Loan received', flow: 'in', icon: 'bank' },
    loanOut: { label: 'Loan repaid', flow: 'out', icon: 'bank' },
    opening: { label: 'Opening balance', flow: 'move', icon: 'flag' },
    journal: { label: 'Journal entry', flow: 'move', icon: 'journal' },
    close: { label: 'Books closed', flow: 'move', icon: 'lock' },
  };
  const DERIVED = new Set(['sale', 'purchase', 'adjust', 'expense', 'receive', 'pay', 'transfer', 'ownerIn', 'ownerOut', 'loanIn', 'loanOut', 'opening', 'close']);

  class BookError extends Error { constructor(msg, field) { super(msg); this.field = field; } }

  const normalOf = (a) => a.normal || TYPES[a.type].normal;
  const sideSign = (a) => (normalOf(a) === 'dr' ? 1 : -1);

  function makeBook(state) {
    const acc = (code) => state.accounts.find((a) => a.code === +code);
    const person = (id) => state.people.find((p) => p.id === id);
    const pname = (id) => person(id)?.name || 'Unknown';
    const bankAccounts = (all) => state.accounts.filter((a) => a.bank && (all || !a.archived));
    const accountsOf = (type, all) => state.accounts.filter((a) => a.type === type && (all || !a.archived));

    // ---------- builders: input -> lines, given running balances ----------
    const L = (code, side, amt, pid) => ({ acc: code, [side]: amt, ...(pid ? { pid } : {}) });
    const due = (run, code, pid) => { const a = acc(code); return sideSign(a) * (run.get(code + '|' + pid) || 0); };

    const item = (id) => (state.items || []).find((x) => x.id === id);
    const q3 = (x) => Math.round(x * 1000) / 1000;
    /** Stock on hand before this entry: quantity, value (paisa) and average unit cost. */
    const stockOf = (run, id) => { const qty = run.get('q|' + id) || 0, value = run.get('v|' + id) || 0; return { qty, value, cost: qty > 0 ? value / qty : run.get('lc|' + id) || 0 }; };
    /** Cost of taking q units out at average cost; the last unit clears the remaining value exactly. */
    const issueCost = (run, id, q) => { const s = stockOf(run, id); return Math.max(0, s.qty > 0 && q >= s.qty ? s.value + Math.round((q - s.qty) * s.cost) : Math.round(q * s.cost)); };
    const IL = (code, side, amt, it, qty) => ({ acc: code, [side]: amt, item: it, qty });
    const payDebit = (i, amt, run) => { // credit side of a purchase or credit expense
      if (i.method !== 'credit') return [L(i.account, 'cr', amt)];
      const adv = Math.min(amt, Math.max(0, due(run, C.supAdv, i.person)));
      return [adv && L(C.supAdv, 'cr', adv, i.person), amt - adv && L(C.ap, 'cr', amt - adv, i.person)].filter(Boolean);
    };

    function buildLines(e, run) {
      const i = e.input || {};
      const amt = i.amount;
      switch (e.kind) {
        case 'purchase': {
          const lines = i.items.map((r) => IL(C.inv, 'dr', Math.round(r.qty * r.price), r.item, r.qty)).filter((l) => l.dr || l.qty);
          return [...lines, ...(amt ? payDebit(i, amt, run) : [])];
        }
        case 'adjust': {
          const it = i.item, qty = i.qty;
          if (qty > 0) { const v = Math.round(qty * (i.cost ?? stockOf(run, it).cost)); return [IL(C.inv, 'dr', v, it, qty), v && L(C.cogs, 'cr', v)].filter(Boolean); }
          const v = issueCost(run, it, -qty);
          return [v && L(C.cogs, 'dr', v), IL(C.inv, 'cr', v, it, qty)].filter(Boolean);
        }
        case 'sale': {
          if (i.items?.length) {
            const lines = [];
            if (i.method === 'credit') { const adv = Math.min(amt, Math.max(0, due(run, C.custAdv, i.person))); if (adv) lines.push(L(C.custAdv, 'dr', adv, i.person)); if (amt - adv) lines.push(L(C.ar, 'dr', amt - adv, i.person)); }
            else lines.push(L(i.account, 'dr', amt));
            let cogs = 0; const invs = [], income = new Map(), loc = new Map(), stock = { get: (k) => (loc.has(k) ? loc.get(k) : run.get(k)), set: (k, v) => loc.set(k, v) };
            for (const r of i.items) {
              const code = item(r.item)?.income || C.cogs, v = Math.round(r.qty * r.price);
              income.set(code, (income.get(code) || 0) + v);
              const c = issueCost(stock, r.item, r.qty);
              cogs += c; invs.push(IL(C.inv, 'cr', c, r.item, -r.qty));
              stock.set('q|' + r.item, q3((stock.get('q|' + r.item) || 0) - r.qty)); stock.set('v|' + r.item, (stock.get('v|' + r.item) || 0) - c);
            }
            if (cogs) lines.push(L(C.cogs, 'dr', cogs));
            for (const [code, v] of income) if (v) lines.push(L(code, 'cr', v));
            return [...lines, ...invs];
          }
          if (i.method === 'credit') {
            const adv = Math.min(amt, Math.max(0, due(run, C.custAdv, i.person)));
            return [adv && L(C.custAdv, 'dr', adv, i.person), amt - adv && L(C.ar, 'dr', amt - adv, i.person), L(i.category, 'cr', amt)].filter(Boolean);
          }
          return [L(i.account, 'dr', amt), L(i.category, 'cr', amt)];
        }
        case 'expense': {
          if (i.method === 'credit') {
            const adv = Math.min(amt, Math.max(0, due(run, C.supAdv, i.person)));
            return [L(i.category, 'dr', amt), adv && L(C.supAdv, 'cr', adv, i.person), amt - adv && L(C.ap, 'cr', amt - adv, i.person)].filter(Boolean);
          }
          return [L(i.category, 'dr', amt), L(i.account, 'cr', amt)];
        }
        case 'receive': {
          const settle = Math.min(amt, Math.max(0, due(run, C.ar, i.person)));
          return [L(i.account, 'dr', amt), settle && L(C.ar, 'cr', settle, i.person), amt - settle && L(C.custAdv, 'cr', amt - settle, i.person)].filter(Boolean);
        }
        case 'pay': {
          const settle = Math.min(amt, Math.max(0, due(run, C.ap, i.person)));
          return [settle && L(C.ap, 'dr', settle, i.person), amt - settle && L(C.supAdv, 'dr', amt - settle, i.person), L(i.account, 'cr', amt)].filter(Boolean);
        }
        case 'transfer': return [L(i.to, 'dr', amt), L(i.account, 'cr', amt)];
        case 'ownerIn': return [L(i.account, 'dr', amt), L(C.capital, 'cr', amt)];
        case 'ownerOut': return [L(C.drawings, 'dr', amt), L(i.account, 'cr', amt)];
        case 'loanIn': return [L(i.account, 'dr', amt), L(C.loan, 'cr', amt, i.person)];
        case 'loanOut': return [L(C.loan, 'dr', amt, i.person), L(i.account, 'cr', amt)];
        case 'opening': {
          if (i.item) { const v = Math.round(i.qty * i.cost); return [IL(C.inv, 'dr', v, i.item, i.qty), v && L(C.capital, 'cr', v)].filter(Boolean); }
          if (i.person) {
            const p = person(i.person);
            if (!p) throw new BookError('Choose a person');
            if (p.kind === 'customer') return i.side === 'theyOwe' ? [L(C.ar, 'dr', amt, p.id), L(C.capital, 'cr', amt)] : [L(C.capital, 'dr', amt), L(C.custAdv, 'cr', amt, p.id)];
            if (p.kind === 'supplier') return i.side === 'iOwe' ? [L(C.capital, 'dr', amt), L(C.ap, 'cr', amt, p.id)] : [L(C.supAdv, 'dr', amt, p.id), L(C.capital, 'cr', amt)];
            return [L(C.capital, 'dr', amt), L(C.loan, 'cr', amt, p.id)];
          }
          return [L(i.account, 'dr', amt), L(C.capital, 'cr', amt)];
        }
        case 'close': {
          // Move every income and expense balance into the Profit account.
          const lines = []; let net = 0;
          for (const a of state.accounts) {
            if (a.type !== 'income' && a.type !== 'expense') continue;
            const v = run.get(String(a.code)) || 0; // dr - cr
            if (!v) continue;
            lines.push(L(a.code, v > 0 ? 'cr' : 'dr', Math.abs(v)));
            net += v;
          }
          if (net) lines.push(L(C.profit, net > 0 ? 'dr' : 'cr', Math.abs(net)));
          return lines;
        }
      }
      throw new BookError('Unknown entry type');
    }

    function checkInput(e) {
      const i = e.input || {};
      const need = (cond, msg, field) => { if (!cond) throw new BookError(msg, field); };
      if (e.kind === 'close') return;
      const qtyOk = (q, signed) => Number.isFinite(q) && q !== 0 && Math.abs(q) <= 9999999.999 && q3(q) === q && (signed || q > 0);
      if (e.kind === 'opening' && i.item) { need(item(i.item), 'Choose an item', 'item'); need(qtyOk(i.qty), 'Enter a quantity', 'qty'); need(Number.isSafeInteger(i.cost) && i.cost >= 0, 'Enter a cost', 'cost'); return; }
      if (e.kind === 'adjust') { need(item(i.item), 'Choose an item', 'item'); need(qtyOk(i.qty, true), 'Enter a quantity', 'qty'); if (i.cost != null) need(Number.isSafeInteger(i.cost) && i.cost >= 0, 'Enter a cost', 'cost'); return; }
      if (e.kind === 'purchase' || (e.kind === 'sale' && i.items?.length)) {
        need(Array.isArray(i.items) && i.items.length, 'Add at least one item', 'items');
        let t = 0;
        for (const r of i.items) { need(item(r.item), 'Choose an item on every row', 'items'); need(qtyOk(r.qty), 'Enter a quantity on every row', 'items'); need(Number.isSafeInteger(r.price) && r.price >= 0, 'Enter a price on every row', 'items'); t += Math.round(r.qty * r.price); }
        need(t === i.amount, 'Item totals changed. Check the rows', 'items');
        if (e.kind === 'purchase') { need(t >= 0 && t <= U.MAX_PAISA, 'Check the total', 'items'); if (i.method === 'credit') { const p = person(i.person); need(p && p.kind === 'supplier', 'Choose a supplier', 'person'); } else if (t) { const a = acc(i.account); need(a && a.bank, 'Choose a cash or bank account', 'account'); } return; }
      }
      need(U.validPaisa(i.amount), 'Enter an amount above zero', 'amount');
      const bank = (code, field = 'account') => { const a = acc(code); need(a && a.bank, 'Choose a cash or bank account', field); };
      const cat = (type) => { const a = acc(i.category); need(a && a.type === type, `Choose ${type === 'income' ? 'an income' : 'an expense'} category`, 'category'); };
      const who = (kind) => { const p = person(i.person); need(p && p.kind === kind, `Choose a ${kind}`, 'person'); };
      switch (e.kind) {
        case 'sale': if (!i.items?.length) cat('income'); i.method === 'credit' ? who('customer') : bank(i.account); break;
        case 'expense': cat('expense'); i.method === 'credit' ? who('supplier') : bank(i.account); break;
        case 'receive': who('customer'); bank(i.account); break;
        case 'pay': who('supplier'); bank(i.account); break;
        case 'transfer': bank(i.account); bank(i.to, 'to'); need(+i.account !== +i.to, 'Choose two different accounts', 'to'); break;
        case 'ownerIn': case 'ownerOut': bank(i.account); break;
        case 'loanIn': case 'loanOut': who('lender'); bank(i.account); break;
        case 'opening': if (!i.person) bank(i.account); break;
      }
    }

    function checkLines(e) {
      const lines = e.lines;
      if (e.kind === 'close') return;
      if (!Array.isArray(lines) || lines.length < (e.kind === 'adjust' || (e.kind === 'opening' && e.input?.item) || e.kind === 'purchase' ? 1 : 2)) throw new BookError('An entry needs at least two lines', 'lines');
      if (lines.length > 60) throw new BookError('An entry can have up to 60 lines', 'lines');
      let dr = 0, cr = 0;
      for (const l of lines) {
        const a = acc(l.acc);
        if (!a) throw new BookError('Choose an account on every line', 'lines');
        const d = l.dr || 0, c = l.cr || 0;
        if (a.code === C.inv) { if (!item(l.item) || !Number.isFinite(l.qty) || !l.qty) throw new BookError('Use a purchase or stock adjustment for inventory', 'lines'); if ((d > 0 && c > 0) || !Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0) throw new BookError('Each line needs either a debit or a credit', 'lines'); }
        else if ((d > 0) === (c > 0) || !Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0 || d > U.MAX_PAISA || c > U.MAX_PAISA)
          throw new BookError('Each line needs either a debit or a credit', 'lines');
        if (a.control) {
          const p = person(l.pid);
          if (!p || p.kind !== a.control) throw new BookError(`${a.name} needs a ${a.control}`, 'lines');
        } else if (l.pid) throw new BookError(`${a.name} can't be linked to a person`, 'lines');
        dr += d; cr += c;
      }
      if (dr !== cr) throw new BookError(`Debits and credits differ by ${U.money(Math.abs(dr - cr))}`, 'lines');
    }

    const orderKey = (e) => e.date + (e.kind === 'close' ? '~' : ' ') + String(e.no).padStart(9, '0');

    /** Derive lines for all entries in date order; validate; return new entry list. Throws BookError. */
    function rebuild(entries) {
      const out = entries.map((e) => ({ ...e, input: e.input ? { ...e.input } : undefined, lines: e.lines ? e.lines.map((l) => ({ ...l })) : [] }));
      out.sort((a, b) => (orderKey(a) < orderKey(b) ? -1 : 1));
      const run = new Map();
      for (const e of out) {
        if (DERIVED.has(e.kind)) { checkInput(e); e.lines = buildLines(e, run); }
        checkLines(e);
        for (const l of e.lines) {
          const v = (l.dr || 0) - (l.cr || 0);
          run.set(String(l.acc), (run.get(String(l.acc)) || 0) + v);
          if (l.pid) run.set(l.acc + '|' + l.pid, (run.get(l.acc + '|' + l.pid) || 0) + v);
          if (l.item) { run.set('q|' + l.item, q3((run.get('q|' + l.item) || 0) + l.qty)); run.set('v|' + l.item, (run.get('v|' + l.item) || 0) + v); if (l.qty > 0 && l.dr > 0) run.set('lc|' + l.item, l.dr / l.qty); }
        }
        for (const l of e.lines) {
          if (!l.pid) continue;
          const a = acc(l.acc);
          if (sideSign(a) * run.get(l.acc + '|' + l.pid) < 0) {
            const err = new BookError(`${pname(l.pid)}'s ${a.name.toLowerCase()} would go below zero on ${U.fmtDate(e.date)}. Check the amounts.`, 'lines');
            err.entry = e; throw err;
          }
        }
      }
      return out;
    }

    // ---------- mutations ----------
    const T = () => U.today();
    function guardDate(date, label = 'date') {
      if (!U.validDate(date)) throw new BookError('Choose a valid date', label);
      if (date > T()) throw new BookError("Dates can't be in the future", label);
      if (date < '2000-01-01') throw new BookError('Choose a date after 2000', label);
      if (state.business.lockDate && date <= state.business.lockDate) throw new BookError(`Books are closed through ${U.fmtDate(state.business.lockDate)}`, label);
    }
    function guardArchived(draft, prev) {
      const used = new Set((prev?.lines || []).map((l) => l.acc));
      const codes = draft.kind === 'journal' ? draft.lines.map((l) => l.acc) : [draft.input?.category, draft.input?.account, draft.input?.to].filter(Boolean);
      for (const c of codes) { const a = acc(c); if (a?.archived && !used.has(a.code)) throw new BookError(`${a.name} is archived`); }
      const p = person(draft.input?.person);
      if (p?.archived && prev?.input?.person !== p.id) throw new BookError(`${p.name} is archived`, 'person');
      const was = new Set([...(prev?.input?.items || []).map((r) => r.item), prev?.input?.item]);
      for (const id of [...(draft.input?.items || []).map((r) => r.item), draft.input?.item]) { const it = item(id); if (it?.archived && !was.has(id)) throw new BookError(`${it.name} is archived`, 'items'); }
    }
    function normalize(draft) {
      const e = { kind: draft.kind, date: draft.date, memo: String(draft.memo || '').trim().slice(0, 140) };
      if (draft.kind === 'journal') e.lines = draft.lines.filter((l) => (l.dr || 0) || (l.cr || 0)).map((l) => ({ acc: +l.acc, ...(l.dr ? { dr: l.dr } : {}), ...(l.cr ? { cr: l.cr } : {}), ...(l.pid ? { pid: l.pid } : {}) }));
      else {
        const i = { ...draft.input };
        for (const k of ['account', 'to', 'category']) if (i[k] != null && i[k] !== '') i[k] = +i[k]; else delete i[k];
        if (!i.person) delete i.person;
        e.input = i;
      }
      return e;
    }
    function add(draft) {
      const e = normalize(draft);
      guardDate(e.date); guardArchived(e);
      e.id = U.uid('e'); e.no = (state.seq.entry || 0) + 1; e.createdAt = new Date().toISOString();
      const next = rebuild([...state.entries, e]);
      state.entries = next; state.seq.entry = e.no;
      return next.find((x) => x.id === e.id);
    }
    function update(id, draft) {
      const prev = state.entries.find((x) => x.id === id);
      if (!prev) throw new BookError('This entry no longer exists');
      if (prev.kind === 'close') throw new BookError('Reopen the books to change a closing entry');
      guardDate(prev.date); const e = normalize(draft); guardDate(e.date); guardArchived(e, prev);
      Object.assign(e, { id: prev.id, no: prev.no, createdAt: prev.createdAt, updatedAt: new Date().toISOString() });
      state.entries = rebuild(state.entries.map((x) => (x.id === id ? e : x)));
      return state.entries.find((x) => x.id === id);
    }
    function remove(id) {
      const prev = state.entries.find((x) => x.id === id);
      if (!prev) return null;
      if (prev.kind === 'close') throw new BookError('Use “Reopen books” to remove a closing entry');
      guardDate(prev.date);
      state.entries = rebuild(state.entries.filter((x) => x.id !== id));
      return prev;
    }
    function restore(entry) { state.entries = rebuild([...state.entries, entry]); return entry; }

    function closeThrough(date) {
      if (!U.validDate(date) || date > T()) throw new BookError('Choose a date up to today', 'date');
      if (state.business.lockDate && date <= state.business.lockDate) throw new BookError(`Books are already closed through ${U.fmtDate(state.business.lockDate)}`, 'date');
      const e = { id: U.uid('e'), no: (state.seq.entry || 0) + 1, kind: 'close', date, memo: `Books closed through ${U.fmtDate(date)}`, input: { through: date }, createdAt: new Date().toISOString() };
      state.entries = rebuild([...state.entries, e]); state.seq.entry = e.no;
      state.business.lockDate = date;
      return e;
    }
    function reopen() {
      const closes = state.entries.filter((e) => e.kind === 'close').sort(U.by((e) => e.date));
      const last = closes.pop();
      if (!last) throw new BookError('Books are not closed');
      state.entries = rebuild(state.entries.filter((e) => e.id !== last.id));
      state.business.lockDate = closes.length ? closes[closes.length - 1].date : '';
      return last;
    }

    // ---------- people & accounts ----------
    // ---------- items ----------
    const items = (all) => (state.items || []).filter((x) => all || !x.archived);
    /** Stock position of an item through a date (default: all). */
    function itemStock(id, to) {
      let qty = 0, value = 0, last = 0;
      for (const e of state.entries) { if (to && e.date > to) continue; for (const l of e.lines) if (l.item === id) { qty = q3(qty + l.qty); value += (l.dr || 0) - (l.cr || 0); if (l.qty > 0 && l.dr > 0) last = l.dr / l.qty; } }
      return { qty, value, cost: qty > 0 ? value / qty : last };
    }
    /** Movements of one item in date order, with running quantity and value. */
    function stockCard(id) {
      let rq = 0, rv = 0; const rows = [];
      for (const e of sorted()) for (const l of e.lines) if (l.item === id) { const v = (l.dr || 0) - (l.cr || 0); rq = q3(rq + l.qty); rv += v; rows.push({ e, qty: l.qty, value: v, rq, rv }); }
      return rows;
    }
    function saveItem(id, patch) {
      const cur = id ? item(id) : null;
      if (id && !cur) throw new BookError('Item not found');
      const name = String(patch.name ?? cur?.name ?? '').trim();
      if (!name) throw new BookError('Enter a name', 'name');
      if (name.length > 60) throw new BookError('Keep the name under 60 characters', 'name');
      if (items(true).some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new BookError('An item with this name exists', 'name');
      const sku = String(patch.sku ?? cur?.sku ?? '').trim().slice(0, 30);
      if (sku && items(true).some((x) => x.id !== id && x.sku?.toLowerCase() === sku.toLowerCase())) throw new BookError('This SKU is already used', 'sku');
      const unit = String(patch.unit ?? cur?.unit ?? 'pcs').trim().slice(0, 12) || 'pcs';
      const price = patch.price ?? cur?.price ?? 0;
      if (!Number.isSafeInteger(price) || price < 0 || price > U.MAX_PAISA) throw new BookError('Enter a price', 'price');
      const income = +(patch.income ?? cur?.income);
      if (acc(income)?.type !== 'income') throw new BookError('Choose an income account', 'income');
      const archived = !!(patch.archived ?? cur?.archived);
      if (archived && cur && itemStock(id).qty !== 0) throw new BookError('Bring the stock to zero before archiving');
      const next = { id: cur?.id || U.uid('i'), name, sku, unit, price, income, archived };
      state.items = state.items || [];
      if (cur) Object.assign(cur, next); else state.items.push(next);
      return cur || next;
    }

    function addPerson({ name, kind, phone = '', note = '' }) {
      name = String(name || '').trim();
      if (!name) throw new BookError('Enter a name', 'name');
      if (name.length > 60) throw new BookError('Keep the name under 60 characters', 'name');
      if (!['customer', 'supplier', 'lender'].includes(kind)) throw new BookError('Choose a type', 'kind');
      if (state.people.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.kind === kind)) throw new BookError(`A ${kind} called ${name} already exists`, 'name');
      const p = { id: U.uid('p'), name, kind, phone: String(phone).trim().slice(0, 30), note: String(note).trim().slice(0, 200), face: U.hash(name + Date.now()) % 25, createdAt: new Date().toISOString() };
      state.people.push(p); return p;
    }
    function updatePerson(id, patch) {
      const p = person(id); if (!p) throw new BookError('Person not found');
      const name = String(patch.name ?? p.name).trim();
      if (!name) throw new BookError('Enter a name', 'name');
      if (state.people.some((x) => x.id !== id && x.kind === p.kind && x.name.toLowerCase() === name.toLowerCase())) throw new BookError('That name is already used', 'name');
      if (patch.archived && personBalance(id).open) throw new BookError(`Settle ${p.name}'s balance before archiving`);
      Object.assign(p, { ...patch, name }); return p;
    }
    function addAccount({ name, type, bank = false }) {
      name = String(name || '').trim();
      if (!name) throw new BookError('Enter an account name', 'name');
      if (state.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new BookError('An account with this name exists', 'name');
      if (!TYPES[type]) throw new BookError('Choose a type', 'type');
      const [lo, hi] = TYPES[type].range;
      const base = bank ? 1000 : type === 'income' ? 4000 : type === 'expense' ? 5000 : lo + 500;
      const taken = new Set(state.accounts.map((a) => a.code));
      let code = bank ? 1010 : base + 1; while (taken.has(code)) code += bank ? 10 : 1;
      if (code > hi || (bank && code >= 1100)) throw new BookError('No free account codes left in this group');
      const a = { code, name, type, group: bank ? 'Cash & bank' : type === 'income' ? 'Sales & income' : type === 'expense' ? 'Expenses' : 'Other', ...(bank ? { bank: true } : {}) };
      state.accounts.push(a); state.accounts.sort(U.by((a) => a.code)); return a;
    }
    function updateAccount(code, patch) {
      const a = acc(code); if (!a) throw new BookError('Account not found');
      if (patch.name != null) {
        const name = String(patch.name).trim();
        if (!name) throw new BookError('Enter an account name', 'name');
        if (state.accounts.some((x) => x.code !== a.code && x.name.toLowerCase() === name.toLowerCase())) throw new BookError('An account with this name exists', 'name');
        a.name = name;
      }
      if (patch.archived != null) {
        if (a.sys) throw new BookError(`${a.name} is a core account and stays active`);
        if (patch.archived && ['asset', 'liability', 'equity'].includes(a.type) && balance(a.code)) throw new BookError('Bring the balance to zero before archiving');
        if (patch.archived && ['income', 'expense'].includes(a.type) && accountsOf(a.type).length <= 1) throw new BookError(`Keep at least one ${a.type} category`);
        a.archived = !!patch.archived;
      }
      return a;
    }

    // ---------- queries ----------
    // Index of journal lines per account and per account|person, built once per change of entries.
    let idxFor = null, idx = null;
    function index() {
      if (idxFor === state.entries) return idx;
      idx = new Map();
      const push = (k, row) => { let a = idx.get(k); if (!a) idx.set(k, (a = [])); a.push(row); };
      for (const e of state.entries) for (const l of e.lines) {
        const row = [e.date, (l.dr || 0) - (l.cr || 0), e.kind === 'close'];
        push(l.acc, row); if (l.pid) push(l.acc + '|' + l.pid, row);
      }
      idxFor = state.entries; return idx;
    }
    const inRange = (e, r = {}) => (!r.from || e.date >= r.from) && (!r.to || e.date <= r.to);
    /** Signed in the account's normal direction. */
    function balance(code, r = {}) {
      const a = acc(code); if (!a) return 0;
      const rows = index().get(r.pid ? a.code + '|' + r.pid : a.code); if (!rows) return 0;
      let v = 0;
      for (const [d, x, cl] of rows) if ((!r.from || d >= r.from) && (!r.to || d <= r.to) && !(r.noClose && cl)) v += x;
      return sideSign(a) * v;
    }
    const typeTotal = (type, r = {}) => accountsOf(type, true).reduce((s, a) => s + balance(a.code, { ...r, noClose: type === 'income' || type === 'expense' }), 0);
    const cashTotal = (to) => bankAccounts(true).reduce((s, a) => s + balance(a.code, { to }), 0);

    function personBalance(pid, to) {
      const r = { pid, to };
      const ar = balance(C.ar, r), ap = balance(C.ap, r), custAdv = balance(C.custAdv, r), supAdv = balance(C.supAdv, r), loan = balance(C.loan, r);
      const net = ar + supAdv - ap - custAdv - loan; // + they owe me, − I owe them
      return { ar, ap, custAdv, supAdv, loan, net, open: !!(ar || ap || custAdv || supAdv || loan) };
    }
    function totals(to) {
      let receive = 0, pay = 0;
      for (const p of state.people) { const b = personBalance(p.id, to); if (b.net > 0) receive += b.net; else pay -= b.net; }
      return { receive, pay };
    }
    function pnl(r) {
      const rows = (type) => accountsOf(type, true).map((a) => ({ a, v: balance(a.code, { ...r, noClose: true }) })).filter((x) => x.v).sort(U.by((x) => -x.v));
      const income = rows('income'), expense = rows('expense');
      const ti = income.reduce((s, x) => s + x.v, 0), te = expense.reduce((s, x) => s + x.v, 0);
      return { income, expense, ti, te, net: ti - te };
    }
    function balanceSheet(to) {
      const rows = (type) => accountsOf(type, true).filter((a) => !['capital', 'drawings', 'profit'].includes(a.sys)).map((a) => ({ a, v: balance(a.code, { to }) })).filter((x) => x.v);
      const assets = rows('asset'), liabilities = rows('liability');
      const capital = balance(C.capital, { to }), drawings = balance(C.drawings, { to }), profitAcc = balance(C.profit, { to });
      const otherEq = rows('equity');
      const current = accountsOf('income', true).reduce((s, a) => s + balance(a.code, { to }), 0) - accountsOf('expense', true).reduce((s, a) => s + balance(a.code, { to }), 0);
      const ta = assets.reduce((s, x) => s + x.v, 0), tl = liabilities.reduce((s, x) => s + x.v, 0);
      const te = capital - drawings + profitAcc + current + otherEq.reduce((s, x) => s + x.v, 0);
      return { assets, liabilities, otherEq, capital, drawings, profitAcc, current, ta, tl, te, diff: ta - tl - te };
    }
    function trialBalance(to) {
      let D = 0, Cr = 0;
      const rows = state.accounts.map((a) => {
        const v = sideSign(a) * balance(a.code, { to });
        const dr = v > 0 ? v : 0, cr = v < 0 ? -v : 0; D += dr; Cr += cr; return { a, dr, cr };
      }).filter((x) => x.dr || x.cr);
      return { rows, dr: D, cr: Cr };
    }
    const sorted = () => state.entries.slice().sort((a, b) => (orderKey(a) < orderKey(b) ? -1 : 1));

    /** Ledger for an account (optionally one person's sub-ledger) or a person's combined account (code 'P'). */
    function ledger({ code, pid, from, to }) {
      const combined = code === 'P';
      const a = combined ? { name: pname(pid), type: 'asset', combined: true } : acc(code);
      const sign = combined ? 1 : sideSign(a);
      const match = (l) => (combined ? !!l.pid && l.pid === pid : l.acc === a.code && (!pid || l.pid === pid));
      let open = 0, run, dr = 0, cr = 0; const rows = [];
      for (const e of sorted()) {
        if (to && e.date > to) break;
        for (const l of e.lines) {
          if (!match(l)) continue;
          const v = (l.dr || 0) - (l.cr || 0);
          if (from && e.date < from) { open += sign * v; continue; }
          run = (run ?? open) + sign * v; dr += l.dr || 0; cr += l.cr || 0;
          rows.push({ e, l, bal: run });
        }
      }
      return { a, sign, open, rows, dr, cr, close: run ?? open };
    }

    /** FIFO ageing of a control account per person. Returns rows with buckets [0-30, 31-60, 61-90, 90+]. */
    function ageing(code, to = T()) {
      const a = acc(code), s = sideSign(a), out = [];
      const ents = sorted().filter((e) => e.date <= to);
      for (const p of state.people) {
        const lots = []; let paid = 0, last = null;
        for (const e of ents) for (const l of e.lines) {
          if (l.acc !== a.code || l.pid !== p.id) continue;
          const v = s * ((l.dr || 0) - (l.cr || 0));
          if (v > 0) lots.push({ date: e.date, v }); else { paid -= v; last = e.date; }
        }
        const b = [0, 0, 0, 0]; let oldest = null;
        for (const lot of lots) {
          const used = Math.min(lot.v, paid); paid -= used; const rem = lot.v - used;
          if (!rem) continue;
          oldest = oldest || lot.date;
          const age = U.daysBetween(lot.date, to);
          b[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += rem;
        }
        const total = b.reduce((x, y) => x + y, 0);
        if (total > 0) out.push({ p, b, total, oldest, days: U.daysBetween(oldest, to), last });
      }
      return out.sort(U.by((x) => -x.total));
    }

    function cashMovement(r) {
      const banks = new Set(bankAccounts(true).map((a) => a.code));
      let inn = 0, out = 0;
      for (const e of state.entries) {
        if (!inRange(e, r)) continue;
        const net = e.lines.reduce((s, l) => s + (banks.has(l.acc) ? (l.dr || 0) - (l.cr || 0) : 0), 0);
        if (net > 0) inn += net; else out -= net;
      }
      const open = r.from ? cashTotal(U.addDays(r.from, -1)) : 0;
      return { open, inn, out, close: open + inn - out };
    }

    /** Income/expense series grouped by day, week or month. */
    function series(r, gran = 'day') {
      const key = (d) => (gran === 'month' ? d.slice(0, 7) : gran === 'week' ? U.addDays(d, -U.weekday(d)) : d);
      const buckets = new Map();
      for (let d = gran === 'month' ? U.monthStart(r.from) : key(r.from); d <= r.to; d = gran === 'month' ? U.addMonths(d, 1) : U.addDays(d, gran === 'week' ? 7 : 1))
        buckets.set(gran === 'month' ? d.slice(0, 7) : d, { k: d, i: 0, x: 0 });
      for (const e of state.entries) {
        if (!inRange(e, r) || e.kind === 'close') continue;
        const b = buckets.get(key(e.date)); if (!b) continue;
        for (const l of e.lines) {
          const a = acc(l.acc);
          if (a.type === 'income') b.i += (l.cr || 0) - (l.dr || 0);
          else if (a.type === 'expense') b.x += (l.dr || 0) - (l.cr || 0);
        }
      }
      return [...buckets.values()];
    }

    /** What a single entry does, in plain words, for lists. */
    function describe(e) {
      const i = e.input || {}, k = KINDS[e.kind] || KINDS.journal;
      const total = e.lines.reduce((s, l) => s + (l.dr || 0), 0);
      let title = e.memo, sub = k.label, flow = k.flow, who = '';
      const accName = (c) => acc(c)?.name || '';
      if (e.kind === 'sale') { title ||= accName(i.category); sub = i.method === 'credit' ? 'Sale on credit' : `Sale · ${accName(i.account)}`; }
      if (e.kind === 'expense') { title ||= accName(i.category); sub = i.method === 'credit' ? 'Bought on credit' : `Expense · ${accName(i.account)}`; }
      if (e.kind === 'receive') { title ||= `Payment from ${pname(i.person)}`; sub = `Payment in · ${accName(i.account)}`; }
      if (e.kind === 'pay') { title ||= `Payment to ${pname(i.person)}`; sub = `Payment out · ${accName(i.account)}`; }
      if (e.kind === 'sale' && i.items?.length) { title = e.memo || i.items.map((r) => item(r.item)?.name || 'Item').join(', '); }
      if (e.kind === 'purchase') { title ||= i.items.map((r) => item(r.item)?.name || 'Item').join(', '); sub = i.method === 'credit' ? 'Purchase on credit' : `Purchase · ${accName(i.account)}`; }
      if (e.kind === 'adjust') { title ||= `${item(i.item)?.name || 'Item'} ${i.qty > 0 ? '+' : '−'}${U.qty(Math.abs(i.qty))}`; sub = 'Stock adjustment'; }
      if (e.kind === 'transfer') { title ||= `${accName(i.account)} → ${accName(i.to)}`; sub = 'Transfer'; }
      if (e.kind === 'ownerIn') { title ||= 'Capital introduced'; sub = `Capital in · ${accName(i.account)}`; }
      if (e.kind === 'ownerOut') { title ||= 'Owner drawings'; sub = `Drawings · ${accName(i.account)}`; }
      if (e.kind === 'loanIn') { title ||= `Loan from ${pname(i.person)}`; sub = `Loan · ${accName(i.account)}`; }
      if (e.kind === 'loanOut') { title ||= `Loan repaid to ${pname(i.person)}`; sub = `Loan · ${accName(i.account)}`; }
      if (e.kind === 'opening') { title ||= i.item ? `Opening stock · ${item(i.item)?.name || 'Item'}` : i.person ? `Opening balance · ${pname(i.person)}` : `Opening balance · ${accName(i.account)}`; }
      if (e.kind === 'journal') title ||= 'Journal entry';
      if (e.kind === 'close') title ||= 'Books closed';
      const pid = i.person || e.lines.find((l) => l.pid)?.pid;
      if (pid) who = pname(pid);
      let amount = total;
      if (e.kind === 'adjust' || (e.kind === 'opening' && i.item)) amount = e.lines.reduce((s, l) => s + (l.acc === C.inv ? (l.dr || l.cr || 0) : 0), 0);
      if (e.kind === 'purchase' || e.kind === 'sale' || e.kind === 'expense' || e.kind === 'receive' || e.kind === 'pay' || e.kind === 'ownerIn' || e.kind === 'ownerOut' || e.kind === 'loanIn' || e.kind === 'loanOut' || e.kind === 'transfer' || (e.kind === 'opening' && !i.item)) amount = i.amount;
      return { title, sub, flow, who, pid, amount, icon: k.icon, label: k.label, locked: !!(state.business.lockDate && e.date <= state.business.lockDate) };
    }

    return { state, acc, person, pname, item, items, itemStock, stockCard, saveItem, bankAccounts, accountsOf, rebuild, add, update, remove, restore, closeThrough, reopen, addPerson, updatePerson, addAccount, updateAccount, balance, typeTotal, cashTotal, personBalance, totals, pnl, balanceSheet, trialBalance, ledger, ageing, cashMovement, series, describe, sorted, buildLines, normalOf, sideSign };
  }

  return { TYPES, TYPE_ORDER, CORE, C, KINDS, DERIVED, BookError, makeBook, normalOf, sideSign };
})();
