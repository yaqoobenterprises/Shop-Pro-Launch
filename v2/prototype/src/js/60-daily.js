/* Shop Pro · daily screens: Overview, Quick entry, Transactions, People */
(() => {
  const U = SP.util, UI = SP.ui, E = SP.engine, A = SP.app, { $, $$, ic } = UI;
  const V = A.views, C = E.C;
  const bk = () => A.book, st = () => A.s;
  const M = (p, o) => U.money(p, o);
  const sign = (d) => (d.flow === 'in' ? 'in' : d.flow === 'out' ? 'out' : '');

  // ===================================================================
  // Quick entry form (page and edit drawer)
  // ===================================================================
  const PRIMARY = [['sale', 'Sale'], ['expense', 'Expense'], ['receive', 'Payment in'], ['pay', 'Payment out']];
  const MORE = [['purchase', 'Purchase'], ['transfer', 'Transfer'], ['ownerIn', 'Capital in'], ['ownerOut', 'Drawings'], ['loanIn', 'Loan in'], ['loanOut', 'Loan repaid']];
  const PERSON_KIND = { purchase: 'supplier', sale: 'customer', receive: 'customer', expense: 'supplier', pay: 'supplier', loanIn: 'lender', loanOut: 'lender' };
  const KIND_L = { customer: 'Customer', supplier: 'Supplier', lender: 'Lender' };

  function freshQ(kind = 'sale') {
    const p = st().prefs;
    return { kind, mode: kind === 'purchase' ? 'items' : 'amount', rows: kind === 'purchase' ? [{ item: '', qty: '', price: '' }] : [], amount: '', category: kind === 'expense' ? p.defaultExpense : p.defaultIncome, method: 'cash', account: C.cash, to: bk().bankAccounts().find((a) => a.code !== C.cash)?.code || '', person: '', date: U.today(), memo: '' };
  }
  function qFromEntry(e) {
    const i = e.input || {};
    const rs = (p) => (p / 100).toFixed(p % 100 ? 2 : 0);
    return { kind: e.kind, mode: i.items?.length ? 'items' : 'amount', rows: (i.items || []).map((r) => ({ item: r.item, qty: String(r.qty), price: rs(r.price) })), amount: rs(i.amount), category: i.category || '', method: i.method || (i.account === C.cash ? 'cash' : 'bank'), account: i.account || C.cash, to: i.to || '', person: i.person || '', date: e.date, memo: e.memo || '' };
  }
  const itemsMode = (q) => q.kind === 'purchase' || (q.kind === 'sale' && q.mode === 'items');
  const hasCategory = (q) => (q.kind === 'sale' && !itemsMode(q)) || q.kind === 'expense';
  const canCredit = (q) => ['sale', 'expense', 'purchase'].includes(q.kind);
  const qtyOf = (v) => { const s = String(v || '').replace(/[,\s]/g, ''); if (!/^\d+(\.\d{1,3})?$/.test(s)) return NaN; const n = +s; return n > 0 && n <= 9999999.999 ? n : NaN; };
  const priceOf = (v) => { if (String(v ?? '').trim() === '') return NaN; const p = U.toPaisa(v); return Number.isSafeInteger(p) && p >= 0 ? p : NaN; };
  const rowsOf = (q) => q.rows.filter((r) => r.item || r.qty || r.price).map((r) => ({ item: r.item, qty: qtyOf(r.qty), price: priceOf(r.price) }));
  const rowsTotal = (rows) => rows.reduce((t, r) => t + (Number.isFinite(r.qty) && Number.isFinite(r.price) ? Math.round(r.qty * r.price) : 0), 0);
  const needsPerson = (q) => (canCredit(q) && q.method === 'credit') || ['receive', 'pay', 'loanIn', 'loanOut'].includes(q.kind);
  function toDraft(q) {
    const input = { amount: U.toPaisa(q.amount) };
    if (itemsMode(q)) { input.items = rowsOf(q); input.amount = rowsTotal(input.items); input.method = q.method; }
    if (hasCategory(q)) { input.category = q.category; input.method = q.method; }
    if (needsPerson(q)) input.person = q.person;
    if (!(canCredit(q) && q.method === 'credit')) input.account = q.method === 'cash' && q.kind !== 'transfer' ? C.cash : q.account;
    if (q.kind === 'transfer') { input.account = q.account; input.to = q.to; }
    return { kind: q.kind, date: q.date, memo: q.memo, input };
  }
  /** Journal lines this draft would post, from balances as of its date, ignoring the entry being edited. */
  function preview(q, editId) {
    const d = toDraft(q);
    if (itemsMode(q) ? !d.input.items.length || d.input.items.some((r) => !r.item || !Number.isFinite(r.qty) || !Number.isFinite(r.price)) : !U.validPaisa(d.input.amount)) return [];
    const raw = new Map(), add = (k, v) => raw.set(k, (raw.get(k) || 0) + v);
    for (const e of st().entries) { if (e.id === editId || e.date > d.date) continue; for (const l of e.lines) { const v = (l.dr || 0) - (l.cr || 0); if (l.pid) add(l.acc + '|' + l.pid, v); if (l.item) { add('q|' + l.item, l.qty); add('v|' + l.item, v); if (l.qty > 0 && l.dr > 0) raw.set('lc|' + l.item, l.dr / l.qty); } } }
    try { return bk().buildLines({ ...d, input: { ...d.input, category: +d.input.category || 0, account: +d.input.account || 0, to: +d.input.to || 0 } }, { get: (k) => raw.get(k) || 0 }); } catch { return []; }
  }
  const byUse = (type) => {
    const n = new Map();
    for (const e of st().entries.slice(-500)) if (e.input?.category) n.set(e.input.category, (n.get(e.input.category) || 0) + 1);
    return bk().accountsOf(type).slice().sort((a, b) => (n.get(b.code) || 0) - (n.get(a.code) || 0) || a.code - b.code);
  };
  const pick = (id, icon, text, ph) => `<button type="button" class="pick" id="${id}">${icon ? ic(icon) : ''}<span>${text || `<span class="ph-t">${ph}</span>`}</span>${ic('chev')}</button>`;

  function formHTML(q, editId) {
    const b = bk(), k = q.kind;
    const cat = b.acc(q.category), person = b.person(q.person), acct = b.acc(q.account), to = b.acc(q.to);
    const pk = PERSON_KIND[k], pb = person ? b.personBalance(person.id) : null;
    const amtP = U.toPaisa(q.amount);
    const flowL = { purchase: 'Paid from', sale: 'Received in', expense: 'Paid from', receive: 'Received in', pay: 'Paid from', ownerIn: 'Into', ownerOut: 'From', loanIn: 'Into', loanOut: 'From' }[k];
    let hint = '';
    if (pb) {
      const full = (v, l) => `<button type="button" class="lnk" data-full="${v}">${l} ${M(v)}</button>`;
      if (k === 'receive') hint = pb.ar ? full(pb.ar, 'Due') : 'No dues · saved as advance';
      if (k === 'pay') hint = pb.ap ? full(pb.ap, 'Due') : 'No dues · saved as advance';
      if (k === 'loanOut' && pb.loan) hint = full(pb.loan, 'Balance');
      if (k === 'sale' && q.method === 'credit' && pb.custAdv) hint = `Advance ${M(pb.custAdv)} applied first`;
      if (k === 'expense' && q.method === 'credit' && pb.supAdv) hint = `Advance ${M(pb.supAdv)} applied first`;
    }
    const amount = `<div class="f" data-field="amount"><label class="lab" for="q-amount">Amount</label><div class="amount-big"><span class="cur">Rs</span><input id="q-amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${U.esc(q.amount)}"><span class="calc" id="q-calc">${U.isExpr(q.amount) && U.validPaisa(amtP) ? '= ' + U.num(amtP) : ''}</span></div></div>`;
    const category = hasCategory(q) ? `<div class="f" data-field="category"><span class="lab">${k === 'sale' ? 'Income account' : 'Expense account'}</span>${pick('q-category', '', cat && `${U.esc(cat.name)} <span class="faint">${cat.code}</span>`, 'Select')}<div class="chips">${byUse(k === 'sale' ? 'income' : 'expense').slice(0, 4).map((a) => `<button type="button" class="chip" data-cat="${a.code}" aria-pressed="${a.code === +q.category}">${U.esc(a.name)}</button>`).join('')}</div></div>` : '';
    const from = `<div class="f" data-field="account"><span class="lab">From</span>${pick('q-from', 'wallet', acct && U.esc(acct.name), 'Select')}</div>`;
    const to2 = `<div class="f" data-field="to"><span class="lab">To</span>${pick('q-to', 'wallet', to && U.esc(to.name), 'Select')}</div>`;
    const method = `<div class="f"><span class="lab">${flowL}</span><div class="seg full" id="q-method"><button type="button" data-m="cash" aria-pressed="${q.method === 'cash'}">Cash</button><button type="button" data-m="bank" aria-pressed="${q.method === 'bank'}">Bank</button>${canCredit(q) ? `<button type="button" data-m="credit" aria-pressed="${q.method === 'credit'}">Credit</button>` : ''}</div></div>`;
    const bank = q.method === 'bank' ? `<div class="f" data-field="account"><span class="lab">Bank account</span>${pick('q-account', 'bank', acct && acct.code !== C.cash && U.esc(acct.name), 'Select')}</div>` : '';
    const who = needsPerson(q) ? `<div class="f" data-field="person"><span class="lab"><span>${KIND_L[pk]}</span><span class="hint">${hint}</span></span><button type="button" class="pick" id="q-person">${person ? UI.avatar(person, 'xs') : ic('user')}<span>${person ? U.esc(person.name) : '<span class="ph-t">Select</span>'}</span>${ic('chev')}</button></div>` : '';
    const gap = '<div class="hide-m"></div>';
    const cells = [itemsMode(q) ? itemsHTML(q) : amount];
    if (q.kind === 'sale' && !itemsMode(q) && bk().items().length) cells[0] = cells[0].replace('<label class="lab" for="q-amount">Amount</label>', '<span class="lab"><label for="q-amount">Amount</label><button type="button" class="lnk hint" data-mode="items">Sell items</button></span>');
    if (itemsMode(q)) cells.push(method, bank || who || gap);
    else if (hasCategory(q)) cells.push(category, method, bank || who || gap);
    else if (k === 'transfer') cells.push(from, to2, gap);
    else if (PERSON_KIND[k]) cells.push(who, method, bank || gap);
    else cells.push(method, bank || gap, gap);
    const lines = preview(q, editId);
    return `<div class="qgrid">${cells.join('')}
<div class="f" data-field="date"><span class="lab">Date</span>${pick('q-date', 'cal', U.fmtDate(q.date) + (q.date === U.today() ? ' · Today' : ''), '')}</div>
<label class="f" data-field="memo"><span class="lab">Note</span><input class="in" id="q-memo" maxlength="140" value="${U.esc(q.memo)}" autocomplete="off"></label></div>
<details class="preview" id="q-prev"${A._prevOpen ? ' open' : ''}><summary><span>Journal</span><span style="display:flex;gap:8px;align-items:center"><span class="faint" id="q-sum">${sumText(lines)}</span>${ic('chev', 'chv')}</span></summary><div class="pl" id="q-lines">${linesHTML(lines)}</div></details>`;
  }
  const sumText = (l) => { const t = l.reduce((x, y) => x + (y.dr || 0), 0); return l.length ? `Dr ${M(t)} = Cr ${M(t)}` : ''; };
  function itemsHTML(q) {
    const b = bk(), buy = q.kind === 'purchase', rows = rowsOf(q), total = rowsTotal(rows);
    const row = (r, i) => { const it = b.item(r.item), qn = qtyOf(r.qty), pn = priceOf(r.price); return `<div class="irow" data-row="${i}">
      <button type="button" class="pick" data-ipick="${i}"><span>${it ? U.esc(it.name) + ` <span class="faint">${U.qty(b.itemStock(it.id).qty)} ${U.esc(it.unit)}</span>` : '<span class="ph-t">Select item</span>'}</span>${ic('chev')}</button>
      <input class="in n" data-iqty="${i}" inputmode="decimal" placeholder="Qty" aria-label="Quantity" value="${U.esc(r.qty)}" autocomplete="off">
      <span class="money-in"><span class="cur">Rs</span><input class="in" data-iprice="${i}" inputmode="decimal" placeholder="0" aria-label="${buy ? 'Cost per unit' : 'Price'}" value="${U.esc(r.price)}" autocomplete="off"></span>
      <b class="n" data-itot="${i}">${Number.isFinite(qn) && Number.isFinite(pn) ? U.n(Math.round(qn * pn)) : '—'}</b>
      <button type="button" class="btn icon sm ghost" data-idel="${i}" aria-label="Remove row">${ic('x')}</button></div>`; };
    return `<div class="f full items-f" data-field="items"><span class="lab"><span>Items</span>${buy ? '' : '<button type="button" class="lnk hint" data-mode="amount">Amount only</button>'}</span>
      <div class="irows"><div class="irow ih"><span>Item</span><span class="n">Qty</span><span>${buy ? 'Cost per unit' : 'Price'}</span><span class="n">Total</span><span></span></div>${q.rows.map(row).join('')}</div>
      <div class="ifoot"><button type="button" class="btn sm ghost" data-iadd>${ic('plus')}Add item</button><span>Total <b id="q-itotal">${M(total)}</b></span></div></div>`;
  }
  function linesHTML(lines) {
    if (!lines.length) return '<div><span></span><b class="faint">—</b><strong></strong></div>';
    const b = bk();
    return lines.map((l) => `<div class="${l.cr ? 'cr' : ''}"><span>${l.dr ? 'Dr' : 'Cr'}</span><b>${l.cr ? 'To ' : ''}${U.esc(b.acc(l.acc)?.name || '—')} <span class="faint">${l.acc}${l.pid ? ' · ' + U.esc(b.pname(l.pid)) : ''}${l.item ? ' · ' + U.esc(b.item(l.item)?.name || '') + ' ' + (l.qty > 0 ? '+' : '−') + U.qty(Math.abs(l.qty)) : ''}</span></b><strong>${M(l.dr || l.cr)}</strong></div>`).join('');
  }

  function mountForm(root, opts) {
    const q = opts.q, box = $('[data-qform]', root);
    const draw = (focus) => { box.innerHTML = formHTML(q, opts.edit); bind(); if (focus) $(focus, box)?.focus(); };
    const refresh = () => {
      const l = preview(q, opts.edit); $('#q-lines', box).innerHTML = linesHTML(l); $('#q-sum', box).textContent = sumText(l);
      if (itemsMode(q)) { q.rows.forEach((r, i) => { const qn = qtyOf(r.qty), pn = priceOf(r.price), el = $(`[data-itot="${i}"]`, box); if (el) el.textContent = Number.isFinite(qn) && Number.isFinite(pn) ? U.n(Math.round(qn * pn)) : '—'; }); $('#q-itotal', box).textContent = M(rowsTotal(rowsOf(q))); }
    };
    function bind() {
      $$('[data-mode]', box).forEach((x) => (x.onclick = () => { q.mode = x.dataset.mode; if (q.mode === 'items' && !q.rows.length) q.rows = [{ item: '', qty: '', price: '' }]; draw(q.mode === 'items' ? '[data-ipick="0"]' : '#q-amount'); }));
      if (itemsMode(q)) {
        const buy = q.kind === 'purchase';
        $$('[data-ipick]', box).forEach((el) => (el.onclick = () => {
          const i = +el.dataset.ipick, r = q.rows[i];
          const setItem = (x) => { r.item = x.id; if (!r.price) { const c = buy ? bk().itemStock(x.id).cost : x.price; if (c) r.price = (Math.round(c) / 100).toFixed(Math.round(c) % 100 ? 2 : 0); } if (!r.qty) r.qty = '1'; draw(`[data-iqty="${i}"]`); };
          UI.pickList(el, { options: bk().items().map((x) => { const sk = bk().itemStock(x.id); return { value: x.id, label: x.name, sub: `${U.qty(sk.qty)} ${x.unit}${buy ? '' : ' · ' + M(x.price)}` }; }), search: true, value: r.item, placeholder: 'Search', addLabel: 'New item', onAdd: (name) => V.items.edit(null, { name, onSaved: setItem }), onPick: (v) => setItem(bk().item(v)) });
        }));
        $$('[data-iqty]', box).forEach((el) => (el.oninput = () => { q.rows[+el.dataset.iqty].qty = el.value; refresh(); }));
        $$('[data-iprice]', box).forEach((el) => (el.oninput = () => { q.rows[+el.dataset.iprice].price = el.value; refresh(); }));
        $$('[data-idel]', box).forEach((el) => (el.onclick = () => { q.rows.splice(+el.dataset.idel, 1); if (!q.rows.length) q.rows.push({ item: '', qty: '', price: '' }); draw(); }));
        $('[data-iadd]', box).onclick = () => { q.rows.push({ item: '', qty: '', price: '' }); draw(`[data-ipick="${q.rows.length - 1}"]`); };
      }
      const amt = $('#q-amount', box);
      if (amt) amt.oninput = () => { const v = amt.value.replace(/[^\d.,+\-*/ ]/g, ''); if (v !== amt.value) amt.value = v; q.amount = v; const p = U.toPaisa(v); $('#q-calc', box).textContent = U.isExpr(v) && U.validPaisa(p) ? '= ' + U.num(p) : ''; refresh(); };
      if (amt) amt.onblur = () => { const p = U.toPaisa(q.amount); if (U.isExpr(q.amount) && U.validPaisa(p)) { q.amount = (p / 100).toFixed(p % 100 ? 2 : 0); amt.value = q.amount; $('#q-calc', box).textContent = ''; } };
      $('#q-memo', box).oninput = (e) => (q.memo = e.target.value);
      $('#q-prev', box).ontoggle = (e) => (A._prevOpen = e.target.open);
      const seg = $('#q-method', box);
      if (seg) { UI.seg(seg); seg.onclick = (e) => { const x = e.target.closest('[data-m]'); if (!x || x.dataset.m === q.method) return; q.method = x.dataset.m; if (q.method === 'bank') q.account = bk().bankAccounts().find((a) => a.code !== C.cash)?.code || ''; if (q.method === 'cash') q.account = C.cash; if (!needsPerson(q)) q.person = ''; setTimeout(() => draw(), UI.reduce() ? 0 : 150); }; }
      const bankPick = (id, key, f = () => true) => { const el = $(id, box); if (el) el.onclick = () => UI.pickList(el, { options: bk().bankAccounts().filter(f).map((a) => ({ value: a.code, label: a.name, sub: M(bk().balance(a.code)) })), value: q[key], onPick: (v) => { q[key] = +v; draw(); } }); };
      bankPick('#q-account', 'account', (a) => a.code !== C.cash); bankPick('#q-from', 'account'); bankPick('#q-to', 'to');
      const cp = $('#q-category', box);
      if (cp) cp.onclick = () => { const type = q.kind === 'sale' ? 'income' : 'expense'; UI.pickList(cp, { options: byUse(type).map((a) => ({ value: a.code, label: a.name, sub: String(a.code) })), value: q.category, addLabel: 'New account', onAdd: (name) => V.accounts.edit(null, { type, name, onSaved: (a) => { q.category = a.code; draw(); } }), onPick: (v) => { q.category = +v; draw(); } }); };
      $$('[data-cat]', box).forEach((c) => (c.onclick = () => { q.category = +c.dataset.cat; draw(); }));
      const pp = $('#q-person', box);
      if (pp) pp.onclick = () => {
        const kind = PERSON_KIND[q.kind];
        const list = st().people.filter((p) => p.kind === kind && !p.archived).map((p) => ({ p, n: bk().personBalance(p.id).net })).sort((x, y) => Math.abs(y.n) - Math.abs(x.n) || x.p.name.localeCompare(y.p.name));
        UI.pickList(pp, { options: list.map(({ p, n }) => ({ value: p.id, label: p.name, icon: UI.avatar(p, 'xs'), sub: n ? M(Math.abs(n)) + (n > 0 ? ' due' : ' owed') : '' })), search: true, value: q.person, placeholder: 'Search', addLabel: `New ${kind}`, onAdd: (name) => V.people.add({ kind, name, onSaved: (p) => { q.person = p.id; draw(); } }), onPick: (v) => { q.person = v; draw('#q-amount'); } });
      };
      const dp = $('#q-date', box);
      dp.onclick = () => UI.calendar(dp, { value: q.date, min: st().business.lockDate ? U.addDays(st().business.lockDate, 1) : undefined, onPick: (d) => { q.date = d; draw(); } });
      $$('[data-full]', box).forEach((x) => (x.onclick = () => { const v = +x.dataset.full; q.amount = (v / 100).toFixed(v % 100 ? 2 : 0); draw('#q-amount'); }));
      box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); submit(); } };
    }
    function submit() {
      UI.clearErrs(box); opts.sheet?.err('');
      const errs = [], rows = itemsMode(q) ? rowsOf(q) : null, p = rows ? rowsTotal(rows) : U.toPaisa(q.amount);
      if (rows) {
        if (!rows.length) errs.push(['items', 'Add at least one item']);
        else if (rows.some((r) => !bk().item(r.item))) errs.push(['items', 'Choose an item on every row']);
        else if (rows.some((r) => !Number.isFinite(r.qty))) errs.push(['items', 'Enter a quantity on every row']);
        else if (rows.some((r) => !Number.isFinite(r.price))) errs.push(['items', `Enter a ${q.kind === 'purchase' ? 'cost' : 'price'} on every row`]);
        else if (q.kind === 'sale' && !U.validPaisa(p)) errs.push(['items', 'Total must be above zero']);
      } else if (!U.validPaisa(p)) errs.push(['amount', q.amount ? 'Invalid amount' : 'Required']);
      if (hasCategory(q) && !bk().acc(q.category)) errs.push(['category', 'Required']);
      if (q.kind === 'transfer') { if (!bk().acc(q.account)) errs.push(['account', 'Required']); if (!bk().acc(q.to)) errs.push(['to', 'Required']); else if (+q.to === +q.account) errs.push(['to', 'Choose another account']); }
      else if (q.method === 'bank' && (!q.account || +q.account === C.cash)) errs.push(['account', 'Required']);
      if (rows && q.kind === 'purchase' && q.method !== 'credit' && q.person && !bk().person(q.person)) q.person = '';
      if (needsPerson(q) && !bk().person(q.person)) errs.push(['person', 'Required']);
      if (errs.length) { errs.slice().reverse().forEach(([f, m]) => UI.fieldErr(box, f, m)); return; }
      try {
        const out = A.commit(opts.edit ? 'Edit entry' : E.KINDS[q.kind].label, (b) => (opts.edit ? b.update(opts.edit, toDraft(q)) : b.add(toDraft(q))), { toast: opts.edit ? 'Saved' : `${E.KINDS[q.kind].label} · ${M(p)}` });
        opts.onDone?.(out);
      } catch (err) { if (!(err.field && UI.fieldErr(box, err.field, err.message))) (opts.sheet ? opts.sheet.err(err.message) : UI.toast(err.message, { error: true })); }
    }
    draw();
    return { submit };
  }

  // ---------- Quick entry page ----------
  let pageQ = null;
  const KINDS = [...PRIMARY.map((x) => x[0]), ...MORE.map((x) => x[0])];
  V.entry = {
    title: 'Quick entry',
    html(p) {
      if (!pageQ || (KINDS.includes(p) && pageQ.kind !== p)) pageQ = freshQ(KINDS.includes(p) ? p : pageQ?.kind || 'sale');
      const q = pageQ, T = U.today(), b = bk();
      const todays = st().entries.filter((e) => e.date === T && e.kind !== 'close').sort(U.by((e) => -e.no));
      const pl = b.pnl({ from: T, to: T }), more = MORE.find((x) => x[0] === q.kind);
      return A.head('Quick entry', '', `<button class="btn" data-journal>${ic('journal')}<span class="lbl">Journal entry</span></button>`) +
        `<div class="qe"><section class="card"><div class="tabs"><div class="seg" id="q-kind">${PRIMARY.map(([k, l]) => `<button data-kind="${k}" aria-pressed="${q.kind === k}">${l}</button>`).join('')}${more ? `<button data-kind="${more[0]}" aria-pressed="true"><span>${more[1]}</span></button>` : ''}</div><button class="btn sm ghost more" id="q-more" aria-haspopup="menu">More${ic('chev')}</button></div>
        <div data-qform></div><div class="postbar"><button class="btn pri" id="q-post" title="Post · Enter">${ic('check')}<span>Post</span></button></div></section>
        <aside class="card"><div class="ch"><h2>Today</h2><span class="mut" style="font-size:12.5px">${U.plural(todays.length, 'entry', 'entries')}</span></div>
        <div class="qtot"><div><small>Income</small><b>${M(pl.ti)}</b></div><div><small>Expenses</small><b>${M(pl.te)}</b></div><div><small>Net</small><b class="${pl.net < 0 ? 'neg' : ''}">${M(pl.net)}</b></div></div>
        ${todays.length ? `<div class="scroll" style="max-height:calc(100dvh - 300px)"><table class="tbl list"><tbody>${todays.map((e) => { const d = b.describe(e); return `<tr class="click" data-entry="${e.id}"><td><b>${U.esc(d.title)}</b><small>${U.esc(d.sub)}${d.who && !d.sub.includes(d.who) ? ' · ' + U.esc(d.who) : ''}</small></td><td class="n">${sign(d) === 'in' ? U.sn(d.amount) : sign(d) === 'out' ? U.sn(-d.amount) : U.n(d.amount)}</td></tr>`; }).join('')}</tbody></table></div>` : UI.empty('', 'No entries today')}</aside></div>`;
    },
    bind(root) {
      const f = mountForm(root, { q: pageQ, onDone: (e) => {
        const keep = { method: pageQ.method, account: pageQ.account, category: pageQ.category, date: pageQ.date, to: pageQ.to };
        pageQ = { ...freshQ(pageQ.kind), ...keep };
        requestAnimationFrame(() => { const x = $('#q-post'); if (x) { x.classList.add('done'); x.querySelector('span').textContent = 'Posted'; setTimeout(() => x.classList.remove('done'), 900); } $(`[data-entry="${e.id}"]`)?.classList.add('sel'); if (!UI.isMobile()) $('#q-amount')?.focus(); });
      } });
      $('#q-post', root).onclick = () => f.submit();
      const setKind = (k) => { pageQ = { ...freshQ(k), amount: pageQ.amount, date: pageQ.date, memo: pageQ.memo }; A.refresh(); if (!UI.isMobile()) $('#q-amount')?.focus(); };
      const seg = $('#q-kind', root); UI.seg(seg);
      seg.addEventListener('click', (e) => { const x = e.target.closest('[data-kind]'); if (x && x.dataset.kind !== pageQ.kind) setTimeout(() => setKind(x.dataset.kind), UI.reduce() ? 0 : 140); });
      $('#q-more', root).onclick = (e) => UI.menu(e.currentTarget, MORE.map(([k, l]) => ({ label: l, run: () => setKind(k) })));
      $('[data-journal]', root).onclick = () => V.journal.open();
      bindEntryRows(root);
      if (!UI.isMobile()) $('#q-amount', root)?.focus();
    },
  };

  function editEntry(id) {
    const e = st().entries.find((x) => x.id === id); if (!e) return;
    if (e.kind === 'journal') return V.journal.open(e);
    if (e.kind === 'adjust' || (e.kind === 'opening' && e.input?.item)) return UI.toast('Delete it and post a new adjustment');
    const s = UI.sheet({ title: `${E.KINDS[e.kind].label} #${e.no}`, size: 'drawer', body: '<div data-qform></div>', foot: `<button class="btn danger grow" data-del>${ic('trash')}Delete</button><button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-save>${ic('check')}Save</button>` });
    const f = mountForm(s.el, { q: qFromEntry(e), edit: id, sheet: s, onDone: () => s.close() });
    $('[data-save]', s.el).onclick = () => f.submit();
    $('[data-del]', s.el).onclick = () => { s.close(); deleteEntry(id); };
  }
  function duplicateEntry(id) {
    const e = st().entries.find((x) => x.id === id); if (!e) return;
    if (e.kind === 'journal') return V.journal.open({ ...e, id: null, date: U.today() });
    pageQ = { ...qFromEntry(e), date: U.today() }; A.go('entry');
  }
  function deleteEntry(id) {
    const e = st().entries.find((x) => x.id === id); if (!e) return;
    try { A.commit('Delete entry', (b) => b.remove(id), { toast: `#${e.no} deleted` }); } catch (err) { UI.toast(err.message, { error: true }); }
  }

  // ---------- rows & entry drawer ----------
  function entryRow(e, { showDate = false } = {}) {
    const d = bk().describe(e), c = sign(d);
    return `<button class="row" data-entry="${e.id}"><span class="main-t"><b>${U.esc(d.title)}</b><small>${showDate ? U.relDate(e.date) + ' · ' : ''}${U.esc(d.sub)}${d.who && !d.sub.includes(d.who) ? ' · ' + U.esc(d.who) : ''}</small></span><span class="amt ${c ? c + '-c' : ''}">${M(d.amount)}</span></button>`;
  }
  const bindEntryRows = (root) => $$('[data-entry]', root).forEach((r) => (r.onclick = () => openEntry(r.dataset.entry)));

  function openEntry(id) {
    const e = st().entries.find((x) => x.id === id); if (!e) return UI.toast('Entry not found', { error: true });
    const b = bk(), d = b.describe(e), i = e.input || {};
    const facts = [
      ['Date', U.fmtDate(e.date)], ['Type', d.label],
      i.category && ['Account', `${U.esc(b.acc(i.category)?.name)} <span class="faint">${i.category}</span>`],
      i.method && ['Method', { cash: 'Cash', bank: 'Bank', credit: 'Credit' }[i.method]],
      i.account && ['From / into', U.esc(b.acc(i.account)?.name)], i.to && ['To', U.esc(b.acc(i.to)?.name)],
      i.items?.length && ['Items', i.items.map((r) => `${U.esc(b.item(r.item)?.name || 'Item')} <span class="faint">${U.qty(r.qty)} × ${U.n(r.price)}</span>`).join('<br>')],
      i.item && ['Item', `<a class="lnk" href="#item-${i.item}">${U.esc(b.item(i.item)?.name || 'Item')}</a> <span class="faint">${i.qty > 0 ? '+' : '−'}${U.qty(Math.abs(i.qty))}</span>`],
      d.who && ['Person', `<a class="lnk" href="#person-${d.pid}">${U.esc(d.who)}</a>`],
      e.memo && ['Note', U.esc(e.memo)],
      ['Entry', `#${e.no}${e.updatedAt ? ' · edited' : ''}`],
    ].filter(Boolean);
    const dr = e.lines.reduce((s, l) => s + (l.dr || 0), 0);
    const s = UI.sheet({
      title: U.esc(d.title), size: 'drawer',
      body: `<div class="big-amt">${M(d.amount)}</div><dl class="kv-row">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
<table class="tbl"><thead><tr><th>Account</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th></tr></thead><tbody>${e.lines.map((l) => `<tr><td>${l.cr ? '<span style="padding-left:14px"></span>' : ''}${U.esc(b.acc(l.acc).name)} <span class="faint">${l.acc}</span>${l.pid ? `<small>${U.esc(b.pname(l.pid))}</small>` : ''}</td><td class="n">${l.dr ? U.n(l.dr) : ''}</td><td class="n">${l.cr ? U.n(l.cr) : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="n">${U.n(dr)}</td><td class="n">${U.n(dr)}</td></tr></tfoot></table>
${d.locked ? `<p class="check" style="color:var(--warn)">${ic('lock')}Closed period</p>` : ''}`,
      foot: e.kind === 'close' ? '<button class="btn" data-close>Close</button>' : `<button class="btn ghost grow" data-dup>${ic('copy')}Duplicate</button>${d.locked ? '' : `<button class="btn danger" data-del>${ic('trash')}Delete</button><button class="btn pri" data-edit>${ic('edit')}Edit</button>`}`,
    });
    if (e.kind === 'adjust' || (e.kind === 'opening' && i.item)) { $('[data-edit]', s.el)?.remove(); $('[data-dup]', s.el)?.remove(); }
    $$('a.lnk', s.el).forEach((a) => a.addEventListener('click', () => s.close()));
    const on = (sel, fn) => { const el = $(sel, s.el); if (el) el.onclick = () => { s.close(); setTimeout(fn, 60); }; };
    on('[data-edit]', () => editEntry(id)); on('[data-del]', () => deleteEntry(id)); on('[data-dup]', () => duplicateEntry(id));
  }
  Object.assign(A, { openEntry, editEntry, entryRow, bindEntryRows, deleteEntry });

  // ===================================================================
  // Overview
  // ===================================================================
  const gran = (r) => { const n = U.daysBetween(r.from, r.to); return n <= 45 ? 'day' : n <= 210 ? 'week' : 'month'; };
  const label = (k, g) => (g === 'month' ? U.MON[+k.slice(5, 7) - 1] + (k.slice(5, 7) === '01' ? ' ' + k.slice(2, 4) : '') : U.fmtDate(k, { short: true }));
  const chartRows = (r) => { const g = gran(r); return bk().series(r, g).map((x) => ({ ...x, l: label(x.k, g), full: g === 'week' ? `Week of ${U.fmtDate(x.k)}` : g === 'month' ? `${U.MONTHS[+x.k.slice(5, 7) - 1]} ${x.k.slice(0, 4)}` : U.fmtDate(x.k) })); };
  A.chartRows = chartRows;
  let chartMode = 'bars';
  const legend = () => (chartMode === 'net' ? '<span><i style="background:var(--in)"></i>Profit</span><span><i style="background:var(--out)"></i>Loss</span>' : '<span><i style="background:var(--chi)"></i>Income</span><span><i style="background:var(--chx)"></i>Expenses</span>');

  V.overview = {
    title: 'Overview',
    html() {
      const b = bk(), r = A.period, prev = U.prevPeriod(r);
      const now = b.pnl(r), was = b.pnl(prev), cash = b.cashTotal(r.to), cashWas = b.cashTotal(prev.to);
      const vs = `vs ${U.fmtDate(prev.from, { short: true })} – ${U.fmtDate(prev.to, { short: true })}`;
      const delta = (a, z, good = 1) => { if (!z) return a ? `<span class="faint">${vs}</span>` : ''; const p = Math.round(((a - z) / Math.abs(z)) * 100); if (!isFinite(p)) return ''; return `<span><b class="${(p >= 0) === (good > 0) ? 'pos' : 'neg'}">${p >= 0 ? '+' : '−'}${Math.abs(p)}%</b> <span class="faint">${vs}</span></span>`; };
      const rows = chartRows(r), sp = (f) => UI.spark(rows.map(f));
      const banks = b.bankAccounts(true).map((a) => ({ a, v: b.balance(a.code, { to: r.to }) })).filter((x) => x.v || !x.a.archived);
      const bt = banks.reduce((s, x) => s + Math.max(0, x.v), 0) || 1;
      const t = b.totals(r.to);
      const people = st().people.map((p) => ({ p, n: b.personBalance(p.id, r.to).net })).filter((x) => x.n).sort((x, y) => Math.abs(y.n) - Math.abs(x.n)).slice(0, 6);
      const top = (list, tot, c) => (list.length ? `<div class="bars">${list.slice(0, 6).map((x) => `<button class="hbar sline" style="display:grid;margin:0;width:100%;padding:5px 6px" data-ledger="${x.a.code}"><span>${U.esc(x.a.name)}</span><b>${M(x.v)}</b><span class="t"><i data-w="${(x.v / (tot || 1)) * 100}" style="--c:var(--${c})"></i></span></button>`).join('')}</div>` : UI.empty('', 'No activity'));
      const recent = b.sorted().filter((e) => e.kind !== 'close').slice(-8).reverse();
      const late = b.ageing(C.ar, r.to).filter((x) => x.days > 30);
      return A.head('Overview', '', A.periodBtn()) +
        `<section class="kpis">
  <a class="kpi" href="#profit"><div class="kl">Income</div><div class="kv">${M(now.ti)}</div><div class="kf">${delta(now.ti, was.ti)}</div></a>
  <a class="kpi" href="#profit"><div class="kl">Expenses</div><div class="kv">${M(now.te)}</div><div class="kf">${delta(now.te, was.te, -1)}</div></a>
  <a class="kpi hero" href="#profit"><div class="kl">${now.net >= 0 ? 'Net profit' : 'Net loss'}</div><div class="kv ${now.net < 0 ? 'neg' : ''}">${M(now.net)}</div><div class="kf">${delta(now.net, was.net)}${now.ti ? `<span class="faint">${Math.round((now.net / now.ti) * 100)}% margin</span>` : ''}</div></a>
  <a class="kpi" href="#balance"><div class="kl">Cash &amp; bank</div><div class="kv">${M(cash)}</div><div class="kf"><span class="faint">${r.to === U.today() ? 'Today' : 'On ' + U.fmtDate(r.to, { short: true })}</span></div></a>
</section>
<div class="grid g21"><section class="card"><div class="ch"><h2>Income &amp; expenses</h2><div style="display:flex;gap:14px;align-items:center"><div class="legend" id="ov-legend">${legend()}</div><div class="seg" id="ov-mode">${[['bars', 'Bars'], ['lines', 'Trend'], ['net', 'Net']].map(([k, l]) => `<button data-mode="${k}" aria-pressed="${chartMode === k}">${l}</button>`).join('')}</div></div></div>
  <div class="chart" id="ov-chart"></div></section>
 <section class="card"><div class="ch"><h2>Cash &amp; bank</h2><a class="lnk" href="#balance">Balance sheet ${ic('arrowR')}</a></div>
  <div id="ov-donut"></div></section></div>
<div class="grid g3"><section class="card"><div class="ch"><h2>Dues</h2><a class="lnk" href="#people">People ${ic('arrowR')}</a></div>
  <div class="duo2"><a href="#receivables"><small>Receivable</small><b>${M(t.receive)}</b></a><a href="#payables"><small>Payable</small><b>${M(t.pay)}</b></a></div>
  ${people.length ? `<table class="tbl list"><tbody>${people.map(({ p, n }) => `<tr class="click" data-person="${p.id}"><td><span class="who">${UI.avatar(p, 'sm')}<span>${U.esc(p.name)}<small>${KIND_L[p.kind]}</small></span></span></td><td class="n">${U.n(Math.abs(n))}<span class="dr-cr">${n > 0 ? 'due' : 'owed'}</span></td></tr>`).join('')}</tbody></table>` : UI.empty('', 'All settled')}</section>
 <section class="card"><div class="ch"><h2>Top income</h2><a class="lnk" href="#profit">P&amp;L ${ic('arrowR')}</a></div>${top(now.income, now.ti, 'chi')}</section>
 <section class="card"><div class="ch"><h2>Top expenses</h2><a class="lnk" href="#profit">P&amp;L ${ic('arrowR')}</a></div>${top(now.expense, now.te, 'chx')}</section></div>
<div class="grid g21"><section class="card"><div class="ch"><h2>Recent entries</h2><a class="lnk" href="#transactions">All ${ic('arrowR')}</a></div>
 ${recent.length ? `<table class="tbl list"><thead><tr><th>Date</th><th>Description</th><th class="hide-m">Type</th><th class="n">Amount (Rs)</th></tr></thead><tbody>${recent.map((e) => { const d = b.describe(e); return `<tr class="click" data-entry="${e.id}"><td style="white-space:nowrap">${U.relDate(e.date)}</td><td><b>${U.esc(d.title)}</b>${d.who ? `<small>${U.esc(d.who)}</small>` : ''}</td><td class="hide-m mut">${U.esc(d.sub)}</td><td class="n">${sign(d) === 'out' ? U.sn(-d.amount) : sign(d) === 'in' ? U.sn(d.amount) : U.n(d.amount)}</td></tr>`; }).join('')}</tbody></table>` : UI.empty('', 'No entries yet', '', `<a class="btn pri" href="#entry">${ic('plus')}New entry</a>`)}</section>
 <section class="card"><div class="ch"><h2>Overdue</h2><span class="mut" style="font-size:12.5px">Over 30 days · Rs</span></div>
 ${late.length ? `<table class="tbl list"><tbody>${late.map((x) => `<tr class="click" data-person="${x.p.id}"><td><span class="who">${UI.avatar(x.p, 'sm')}<span>${U.esc(x.p.name)}<small>${x.days} days</small></span></span></td><td class="n neg">${U.n(x.total)}</td></tr>`).join('')}</tbody></table>` : UI.empty('', 'Nothing overdue')}</section></div>`;
    },
    bind(root) {
      A.bindPeriod(root);
      const pal = ['var(--acc)', 'color-mix(in srgb,var(--acc) 62%,var(--s1))', 'color-mix(in srgb,var(--acc) 38%,var(--s2))', 'color-mix(in srgb,var(--ink3) 70%,var(--s1))', 'color-mix(in srgb,var(--warn) 60%,var(--s1))'];
      const bs = bk().bankAccounts(true).map((a) => ({ a, v: bk().balance(a.code, { to: A.period.to }) })).filter((x) => x.v || !x.a.archived);
      UI.donut($('#ov-donut', root), bs.map((x, i) => ({ label: x.a.name, v: x.v, color: pal[i % pal.length], onClick: () => V.ledger.openFor(x.a.code) })), { total: bs.reduce((s, x) => s + x.v, 0), label: 'Total' });
      const ch = UI.chart($('#ov-chart', root), { rows: chartRows(A.period), mode: chartMode });
      const seg = $('#ov-mode', root); UI.seg(seg);
      seg.addEventListener('click', (e) => { const x = e.target.closest('[data-mode]'); if (!x) return; chartMode = x.dataset.mode; ch.set({ mode: chartMode }); $('#ov-legend', root).innerHTML = legend(); });
      UI.grow(root); bindEntryRows(root);
      $$('[data-ledger]', root).forEach((x) => (x.onclick = () => V.ledger.openFor(+x.dataset.ledger)));
      $$('[data-person]', root).forEach((x) => (x.onclick = () => A.go('person', x.dataset.person)));
    },
  };

  // ===================================================================
  // Transactions
  // ===================================================================
  const TX = { q: '', type: 'all', from: '', to: '', limit: 100 };
  const TYPES = [['all', 'All'], ['sale', 'Sales'], ['expense', 'Expenses'], ['pay', 'Payments'], ['transfer', 'Transfers'], ['owner', 'Capital'], ['loan', 'Loans'], ['journal', 'Journal']];
  const matchType = (e, t) => t === 'all' || (t === 'pay' ? ['receive', 'pay'].includes(e.kind) : t === 'owner' ? ['ownerIn', 'ownerOut'].includes(e.kind) : t === 'loan' ? ['loanIn', 'loanOut'].includes(e.kind) : t === 'journal' ? ['journal', 'opening', 'close'].includes(e.kind) : e.kind === t);
  function txList() {
    const b = bk(), q = TX.q.trim().toLowerCase().replace(/^#/, '');
    return b.sorted().filter((e) => matchType(e, TX.type) && (!TX.from || e.date >= TX.from) && (!TX.to || e.date <= TX.to) && (!q || (() => { const d = b.describe(e); return [e.no, d.title, d.sub, d.who, e.memo, U.num(d.amount), d.amount / 100, ...e.lines.map((l) => b.acc(l.acc)?.name)].join(' ').toLowerCase().includes(q); })())).reverse();
  }
  function txTable(list) {
    const b = bk();
    if (!list.length) return TX.q || TX.type !== 'all' || TX.from ? UI.empty('', 'No matching entries', '', '<button class="btn sm" data-clear>Clear filters</button>') : UI.empty('', 'No entries yet', '', `<a class="btn pri" href="#entry">${ic('plus')}New entry</a>`);
    const shown = list.slice(0, TX.limit), tot = new Map();
    let ti = 0, to = 0;
    for (const e of list) { const d = b.describe(e), t = tot.get(e.date) || { i: 0, o: 0 }; if (d.flow === 'in') { t.i += d.amount; ti += d.amount; } if (d.flow === 'out') { t.o += d.amount; to += d.amount; } tot.set(e.date, t); }
    let day = '', html = '';
    for (const e of shown) {
      const d = b.describe(e), c = sign(d);
      if (e.date !== day) { day = e.date; const t = tot.get(day); html += `<tr class="day"><td colspan="4">${U.fmtDate(day)}${U.daysBetween(day, U.today()) < 2 ? ' · ' + U.relDate(day) : ''}</td><td class="n">${t.i ? U.sn(t.i) : ''}${t.i && t.o ? ' · ' : ''}${t.o ? U.sn(-t.o) : ''}</td></tr>`; }
      const acc = e.input?.category ? b.acc(e.input.category)?.name : e.lines.find((l) => !b.acc(l.acc).bank && !b.acc(l.acc).control)?.acc ? b.acc(e.lines.find((l) => !b.acc(l.acc).bank && !b.acc(l.acc).control).acc).name : '';
      html += `<tr class="click" data-entry="${e.id}" title="${U.esc(d.title)}"><td class="faint hide-m" style="width:64px">#${e.no}</td><td><b>${U.esc(d.title)}</b><small>${U.esc(d.sub)}</small></td><td class="hide-m">${U.esc(d.who || '')}</td><td class="hide-m mut">${U.esc(acc || '')}</td><td class="n">${c === 'in' ? U.sn(d.amount) : c === 'out' ? U.sn(-d.amount) : `<span class="mut">${U.n(d.amount)}</span>`}${d.locked ? ` <span class="faint" title="Closed period">${ic('lock')}</span>` : ''}</td></tr>`;
    }
    return `<div class="scroll"><table class="tbl list rwd"><thead><tr><th class="hide-m">No</th><th>Description</th><th class="hide-m">Person</th><th class="hide-m">Account</th><th class="n">Amount (Rs)</th></tr></thead><tbody>${html}</tbody><tfoot><tr><td class="hide-m"></td><td>${U.plural(list.length, 'entry', 'entries')}</td><td class="hide-m"></td><td class="hide-m"></td><td class="n">${U.sn(ti)} · ${U.sn(-to)}</td></tr></tfoot></table></div>${list.length > TX.limit ? `<button class="btn wide" data-more style="margin-top:10px">Show more · ${list.length - TX.limit} left</button>` : ''}`;
  }
  V.transactions = {
    title: 'Transactions',
    html() {
      const filtered = TX.q || TX.type !== 'all' || TX.from;
      return A.head('Transactions', '', `<button class="btn" data-export>${ic('dl')}<span class="lbl">Export</span></button>`) +
        `<div class="ptabs"><div class="chips scroll" id="tx-types">${TYPES.map(([k, l]) => `<button class="chip" data-t="${k}" aria-pressed="${TX.type === k}">${l}</button>`).join('')}</div>
        <div style="display:flex;gap:8px;flex:1;justify-content:flex-end;min-width:min(100%,420px)"><label class="searchbox">${ic('search')}<input data-search id="tx-q" placeholder="Search" value="${U.esc(TX.q)}" aria-label="Search transactions"></label>
        <button class="pick" id="tx-period" style="width:auto;min-height:40px;background:var(--s1);box-shadow:var(--shadow)">${ic('cal')}<span>${TX.from ? UI.periodLabel({ from: TX.from, to: TX.to }, st().business.fyStartMonth) : 'All dates'}</span>${ic('chev')}</button>${filtered ? `<button class="btn ghost" data-clear>${ic('x')}Clear</button>` : ''}</div></div>
        <section class="card" id="tx-body">${txTable(txList())}</section>`;
    },
    bind(root) {
      const wire = () => { bindEntryRows(root); const m = $('[data-more]', root); if (m) m.onclick = () => { TX.limit += 300; body(); }; $$('[data-clear]', root).forEach((x) => (x.onclick = () => { Object.assign(TX, { q: '', type: 'all', from: '', to: '', limit: 150 }); A.refresh(); })); };
      const body = () => { $('#tx-body', root).innerHTML = txTable(txList()); wire(); };
      let t; $('#tx-q', root).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { TX.q = e.target.value; TX.limit = 150; body(); }, 120); };
      $$('[data-t]', root).forEach((x) => (x.onclick = () => { TX.type = x.dataset.t; TX.limit = 150; A.refresh(); }));
      const pb = $('#tx-period', root);
      pb.onclick = () => UI.periodPicker(pb, { value: TX.from ? { from: TX.from, to: TX.to } : { from: U.monthStart(U.today()), to: U.today() }, fy: st().business.fyStartMonth, onPick: (r) => { if (r.from === '2000-01-01') TX.from = TX.to = ''; else Object.assign(TX, r); A.refresh(); } });
      $('[data-export]', root).onclick = () => { const b = bk(); A.csv(`transactions-${U.today()}.csv`, [['Entry', 'Date', 'Type', 'Description', 'Person', 'Account code', 'Account', 'Debit', 'Credit'], ...txList().slice().reverse().flatMap((e) => { const d = b.describe(e); return e.lines.map((l) => [e.no, e.date, d.label, d.title, l.pid ? b.pname(l.pid) : '', l.acc, b.acc(l.acc).name, l.dr ? A.rs(l.dr) : '', l.cr ? A.rs(l.cr) : '']); })]); };
      wire();
    },
  };

  // ===================================================================
  // People
  // ===================================================================
  const PP = { kind: 'all', q: '' };
  V.people = {
    title: 'People',
    html() {
      const all = st().people.filter((p) => !p.archived), count = (k) => all.filter((p) => k === 'all' || p.kind === k).length, t = bk().totals();
      return A.head('People', '', `<button class="btn pri" data-add>${ic('plus')}<span class="lbl">Add person</span></button>`) +
        `<section class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))"><a class="kpi" href="#receivables"><div class="kl">Receivable</div><div class="kv">${M(t.receive)}</div></a><a class="kpi" href="#payables"><div class="kl">Payable</div><div class="kv">${M(t.pay)}</div></a><div class="kpi"><div class="kl">Net</div><div class="kv">${M(t.receive - t.pay)}</div></div></section>
        <div class="ptabs" style="margin-top:12px"><div class="chips">${[['all', 'All'], ['customer', 'Customers'], ['supplier', 'Suppliers'], ['lender', 'Lenders']].map(([k, l]) => `<button class="chip" data-k2="${k}" aria-pressed="${PP.kind === k}">${l} <span class="n">${count(k)}</span></button>`).join('')}</div>
        <label class="searchbox">${ic('search')}<input data-search id="pp-q" placeholder="Search" value="${U.esc(PP.q)}" aria-label="Search people"></label></div>
        <section class="card" id="pp-list"></section>`;
    },
    bind(root) {
      const draw = () => {
        const b = bk(), q = PP.q.trim().toLowerCase();
        const list = st().people.filter((p) => !p.archived && (PP.kind === 'all' || p.kind === PP.kind) && (!q || (p.name + ' ' + p.phone).toLowerCase().includes(q))).map((p) => ({ p, b: b.personBalance(p.id) })).sort((x, y) => Math.abs(y.b.net) - Math.abs(x.b.net) || x.p.name.localeCompare(y.p.name));
        $('#pp-list', root).innerHTML = list.length ? `<div class="scroll"><table class="tbl list rwd"><thead><tr><th>Name</th><th>Type</th><th class="hide-m">Phone</th><th class="n hide-m">Receivable (Rs)</th><th class="n hide-m">Payable (Rs)</th><th class="n hide-m">Advance (Rs)</th><th class="n">Balance (Rs)</th></tr></thead><tbody>${list.map(({ p, b: x }) => `<tr class="click" data-person="${p.id}"><td><span class="who">${UI.avatar(p, 'sm')}<b>${U.esc(p.name)}</b></span></td><td class="mut">${KIND_L[p.kind]}</td><td class="hide-m mut">${U.esc(p.phone || '')}</td><td class="n hide-m">${x.ar ? U.n(x.ar) : ''}</td><td class="n hide-m">${x.ap || x.loan ? U.n(x.ap + x.loan) : ''}</td><td class="n hide-m">${x.custAdv || x.supAdv ? U.n(x.custAdv + x.supAdv) : ''}</td><td class="n ${x.net ? '' : 'faint'}">${x.net ? U.n(Math.abs(x.net)) + `<span class="dr-cr">${x.net > 0 ? 'due' : 'owed'}</span>` : 'Settled'}</td></tr>`).join('')}</tbody></table></div>` : q ? UI.empty('', 'No match', '', `<button class="btn pri sm" data-add2>${ic('plus')}Add “${U.esc(PP.q)}”</button>`) : UI.empty('', 'No people yet', '', `<button class="btn pri sm" data-add2>${ic('plus')}Add person</button>`);
        $$('[data-person]', root).forEach((r) => (r.onclick = () => A.go('person', r.dataset.person)));
        const a2 = $('[data-add2]', root); if (a2) a2.onclick = () => V.people.add({ name: PP.q, kind: PP.kind === 'all' ? 'customer' : PP.kind });
      };
      $('[data-add]', root).onclick = () => V.people.add({ kind: PP.kind === 'all' ? 'customer' : PP.kind });
      $$('[data-k2]', root).forEach((x) => (x.onclick = () => { PP.kind = x.dataset.k2; A.refresh(); }));
      $('#pp-q', root).oninput = (e) => { PP.q = e.target.value; draw(); };
      draw();
    },
    add({ kind = 'customer', name = '', onSaved, person } = {}) {
      const edit = !!person; let k = person?.kind || kind, side = k === 'customer' ? 'theyOwe' : 'iOwe';
      const s = UI.sheet({ title: edit ? 'Edit person' : 'Add person', size: 'mid', body: `<form id="pf" class="qgrid" novalidate>
        <label class="f full" data-field="name"><span class="lab">Name</span><input class="in" id="pf-name" maxlength="60" value="${U.esc(person?.name || name)}" autocomplete="off" autofocus></label>
        ${edit ? '' : `<div class="f full"><span class="lab">Type</span><div class="seg full" id="pf-kind">${['customer', 'supplier', 'lender'].map((x) => `<button type="button" data-v="${x}" aria-pressed="${x === k}">${KIND_L[x]}</button>`).join('')}</div></div>`}
        <label class="f ${edit ? 'full' : ''}" data-field="phone"><span class="lab">Phone</span><input class="in" id="pf-phone" type="tel" maxlength="30" value="${U.esc(person?.phone || '')}" autocomplete="off"></label>
        ${edit ? `<label class="f full"><span class="lab">Note</span><textarea class="in" id="pf-note" maxlength="200">${U.esc(person.note || '')}</textarea></label>` : `<div class="f" data-field="open"><span class="lab">Opening balance</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="pf-open" inputmode="decimal" placeholder="0"></span></div><div class="f full"><div class="seg full" id="pf-side"></div></div>`}
      </form>`, foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-save>${ic('check')}${edit ? 'Save' : 'Add'}</button>` });
      const drawSide = () => { const sd = $('#pf-side', s.el); if (!sd) return; const o = k === 'lender' ? [['iOwe', 'I owe them']] : [['theyOwe', 'They owe me'], ['iOwe', 'I owe them']]; if (!o.some((x) => x[0] === side)) side = o[0][0]; sd._seg = false; sd.innerHTML = o.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === side}">${l}</button>`).join(''); UI.seg(sd); };
      const ks = $('#pf-kind', s.el); if (ks) { UI.seg(ks); ks.addEventListener('click', (e) => { const x = e.target.closest('[data-v]'); if (x) { k = x.dataset.v; side = k === 'customer' ? 'theyOwe' : 'iOwe'; drawSide(); } }); }
      $('#pf-side', s.el)?.addEventListener('click', (e) => { const x = e.target.closest('[data-v]'); if (x) side = x.dataset.v; });
      drawSide();
      const save = () => {
        UI.clearErrs(s.el); s.err('');
        const nm = $('#pf-name', s.el).value, ph = $('#pf-phone', s.el).value, op = $('#pf-open', s.el)?.value.trim(), amt = op ? U.toPaisa(op) : 0;
        if (op && !U.validPaisa(amt)) return UI.fieldErr(s.el, 'open', 'Invalid amount');
        try {
          const p = A.commit(edit ? 'Edit person' : 'Add person', (bb) => {
            if (edit) return bb.updatePerson(person.id, { name: nm, phone: ph.trim(), note: $('#pf-note', s.el).value.trim() });
            const np = bb.addPerson({ name: nm, kind: k, phone: ph });
            if (amt) bb.add({ kind: 'opening', date: U.today(), memo: 'Opening balance', input: { person: np.id, side, amount: amt } });
            return np;
          }, { toast: edit ? 'Saved' : `${nm.trim()} added`, undo: !edit });
          s.close(); onSaved?.(p);
        } catch (err) { if (!(err.field && UI.fieldErr(s.el, err.field, err.message))) s.err(err.message); }
      };
      $('[data-save]', s.el).onclick = save;
      $('#pf', s.el).onsubmit = (e) => { e.preventDefault(); save(); };
      $('#pf', s.el).onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); save(); } };
    },
  };

  // ---------- one person ----------
  V.person = {
    title: (id) => bk().person(id)?.name || 'Person',
    html(id) {
      const b = bk(), p = b.person(id);
      if (!p) return A.head('Not found', '', '', `<a class="crumb" href="#people">${ic('arrowL')}People</a>`) + UI.empty('', 'This person no longer exists', '', '<a class="btn" href="#people">People</a>');
      const pb = b.personBalance(id), lg = b.ledger({ code: 'P', pid: id });
      const fyFrom = U.fyStart(U.today(), st().business.fyStartMonth);
      const ents = st().entries.filter((e) => e.lines.some((l) => l.pid === id));
      const volume = ents.filter((e) => e.date >= fyFrom && ['sale', 'expense', 'loanIn'].includes(e.kind)).reduce((s, e) => s + e.input.amount, 0);
      const lastPay = ents.filter((e) => ['receive', 'pay', 'loanOut'].includes(e.kind)).sort(U.by((e) => e.date)).pop();
      const act = { customer: ['receive', 'Receive payment', 'arrowIn'], supplier: ['pay', 'Make payment', 'arrowOut'], lender: ['loanOut', 'Repay loan', 'arrowOut'] }[p.kind];
      const parts = [pb.ar && ['Receivable', pb.ar], pb.custAdv && ['Advance received', pb.custAdv], pb.ap && ['Payable', pb.ap], pb.supAdv && ['Advance paid', pb.supAdv], pb.loan && ['Loan', pb.loan]].filter(Boolean);
      return A.head(`<span class="phero"><button class="facebtn bare" data-face title="Change photo">${UI.avatar(p, 'lg')}</button><span>${U.esc(p.name)}</span></span>`, `${KIND_L[p.kind]}${p.phone ? ' · ' + U.esc(p.phone) : ''}${p.archived ? ' · Archived' : ''}`,
        `<button class="btn" data-edit>${ic('edit')}<span class="lbl">Edit</span></button><button class="btn icon" data-more aria-label="More">${ic('dots')}</button><button class="btn pri" data-act2="${act[0]}">${ic(act[2])}<span class="lbl">${act[1]}</span></button>`, `<a class="crumb" href="#people">${ic('arrowL')}People</a>`) +
        `<div class="figs"><div class="lead ${pb.net < 0 ? 'owe' : ''}"><small>${pb.net > 0 ? 'Owes you' : pb.net < 0 ? 'You owe' : 'Balance'}</small><b>${M(Math.abs(pb.net))}</b></div>${parts.map(([l, v]) => `<div><small>${l}</small><b>${M(v)}</b></div>`).join('')}<div><small>${p.kind === 'customer' ? 'Credit sales' : p.kind === 'supplier' ? 'Credit purchases' : 'Borrowed'} · ${U.fyLabel(U.today(), st().business.fyStartMonth)}</small><b>${M(volume)}</b></div><div><small>Last payment</small><b>${lastPay ? M(lastPay.input.amount) : '—'}</b>${lastPay ? `<small>${U.fmtDate(lastPay.date)}</small>` : ''}</div></div>
        <section class="card"><div class="ch"><h2>Statement</h2><div class="acts"><button class="btn sm ghost" data-csv>${ic('dl')}CSV</button><button class="btn sm ghost" data-print>${ic('print')}Print</button></div></div>
        ${lg.rows.length ? `<div class="scroll"><table class="tbl list"><thead><tr><th>Date</th><th>No</th><th>Details</th><th class="hide-m">Account</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th><th class="n">Balance (Rs)</th></tr></thead><tbody>${lg.rows.slice().reverse().map(({ e, l, bal }) => `<tr class="click" data-entry="${e.id}"><td style="white-space:nowrap">${U.fmtDate(e.date)}</td><td class="faint">#${e.no}</td><td>${U.esc(b.describe(e).title)}</td><td class="hide-m mut">${U.esc(b.acc(l.acc).name)}</td><td class="n">${l.dr ? U.n(l.dr) : ''}</td><td class="n">${l.cr ? U.n(l.cr) : ''}</td><td class="n"><b>${U.n(Math.abs(bal))}</b><span class="dr-cr">${bal > 0 ? 'Dr' : bal < 0 ? 'Cr' : ''}</span></td></tr>`).join('')}</tbody></table></div>` : UI.empty('', 'No entries')}</section>`;
    },
    bind(root, id) {
      const b = bk(), p = b.person(id); if (!p) return;
      bindEntryRows(root);
      $('[data-edit]', root).onclick = () => V.people.add({ person: p });
      $('[data-face]', root).onclick = () => UI.facePicker({ title: p.name, person: p, onPick: (ph) => A.commit('Photo', (bb) => bb.updatePerson(id, { photo: ph || '' }), { toast: ph ? 'Photo saved' : 'Photo removed', undo: false }) });
      $('[data-act2]', root).onclick = (e) => { pageQ = { ...freshQ(e.currentTarget.dataset.act2), person: id }; A.go('entry'); };
      const stmt = () => b.ledger({ code: 'P', pid: id });
      $('[data-csv]', root).onclick = () => A.csv(`statement-${p.name.replace(/\W+/g, '-').toLowerCase()}.csv`, [['Statement', p.name], [], ['Date', 'Entry', 'Details', 'Account', 'Debit', 'Credit', 'Balance'], ...stmt().rows.map(({ e, l, bal }) => [e.date, e.no, b.describe(e).title, b.acc(l.acc).name, l.dr ? A.rs(l.dr) : '', l.cr ? A.rs(l.cr) : '', A.rs(bal)])]);
      $('[data-print]', root).onclick = () => { const lg = stmt(); A.print(`Statement · ${p.name}`, `<table><thead><tr><th>Date</th><th>Details</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr></thead><tbody>${lg.rows.map(({ e, l, bal }) => `<tr><td>${U.fmtDate(e.date)}</td><td>${U.esc(b.describe(e).title)}<small>${U.esc(b.acc(l.acc).name)}</small></td><td class="n">${l.dr ? M(l.dr) : ''}</td><td class="n">${l.cr ? M(l.cr) : ''}</td><td class="n">${M(bal)}</td></tr>`).join('')}</tbody><tfoot><tr><td></td><td>Closing balance</td><td></td><td></td><td class="n">${M(lg.close)}</td></tr></tfoot></table>`); };
      $('[data-more]', root).onclick = (e) => UI.menu(e.currentTarget, [
        p.kind === 'customer' && { label: 'Sale on credit', icon: 'arrowIn', run: () => { pageQ = { ...freshQ('sale'), method: 'credit', person: id }; A.go('entry'); } },
        p.kind === 'supplier' && { label: 'Purchase on credit', icon: 'arrowOut', run: () => { pageQ = { ...freshQ('expense'), method: 'credit', person: id }; A.go('entry'); } },
        p.kind === 'lender' && { label: 'Loan received', icon: 'bank', run: () => { pageQ = { ...freshQ('loanIn'), person: id }; A.go('entry'); } },
        { label: 'Ledger', icon: 'ledger', run: () => V.ledger.openFor('P', id) },
        { label: 'Copy reminder', icon: 'copy', run: async () => { const n = b.personBalance(id).net; const msg = `Assalam o Alaikum ${p.name}. Balance with ${st().business.name}: ${M(Math.abs(n))}${n > 0 ? ' due' : ''}.`; try { await navigator.clipboard.writeText(msg); UI.toast('Reminder copied'); } catch { UI.toast(msg); } } },
        '-',
        { label: p.archived ? 'Restore' : 'Archive', icon: 'archive', danger: !p.archived, run: () => { try { A.commit(p.archived ? 'Restore person' : 'Archive person', (bb) => bb.updatePerson(id, { archived: !p.archived }), { toast: p.archived ? 'Restored' : 'Archived' }); } catch (err) { UI.toast(err.message, { error: true }); } } },
      ].filter(Boolean));
    },
  };

  Object.assign(A, { freshQ, setQuick: (q) => (pageQ = q), openEntry });
})();
