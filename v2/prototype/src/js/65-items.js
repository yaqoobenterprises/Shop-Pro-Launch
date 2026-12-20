/* Items and stock: list, one item's stock card, add/edit item, stock adjustment. */
(() => {
  const U = SP.util, UI = SP.ui, E = SP.engine, A = SP.app, { $, $$, ic } = UI;
  const V = A.views, C = E.C;
  const bk = () => A.book, st = () => A.s;
  const M = (p) => U.money(Math.round(p));
  const N = (p) => U.n(Math.round(p));
  const IQ = { q: '' };
  const qtyCell = (q, unit) => `<span class="${q < 0 ? 'neg' : ''}">${U.qty(q)}</span>${unit ? ` <span class="faint">${U.esc(unit)}</span>` : ''}`;
  const parseQty = (v) => { const s = String(v || '').replace(/[,\s]/g, ''); if (!/^\d+(\.\d{1,3})?$/.test(s)) return NaN; const n = +s; return n > 0 && n <= 9999999.999 ? n : NaN; };

  V.items = {
    title: 'Items',
    html() {
      const b = bk(), list = b.items();
      const stock = list.map((x) => b.itemStock(x.id));
      const value = stock.reduce((t, s) => t + s.value, 0), out = stock.filter((s) => s.qty <= 0).length;
      return A.head('Items', '', `<button class="btn pri" data-add>${ic('plus')}<span class="lbl">Add item</span></button>`) +
        `<section class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="kpi"><div class="kl">Items</div><div class="kv">${list.length}</div></div>
          <a class="kpi" href="#ledger-${C.inv}"><div class="kl">Stock value</div><div class="kv">${M(value)}</div><div class="kf">At average cost</div></a>
          <div class="kpi"><div class="kl">Out of stock</div><div class="kv ${out ? 'neg' : ''}">${out}</div></div></section>
        <section class="card"><div class="ch"><h2>Stock</h2><label class="searchbox sm">${ic('search')}<input data-search id="it-q" placeholder="Search" value="${U.esc(IQ.q)}" aria-label="Search items"></label></div><div id="it-list"></div></section>`;
    },
    bind(root) {
      const draw = () => {
        const b = bk(), q = IQ.q.trim().toLowerCase();
        const rows = b.items().filter((x) => !q || (x.name + ' ' + x.sku).toLowerCase().includes(q)).map((x) => ({ x, s: b.itemStock(x.id) })).sort((a, c) => a.x.name.localeCompare(c.x.name));
        $('#it-list', root).innerHTML = rows.length
          ? `<div class="scroll"><table class="tbl list rwd"><thead><tr><th>Item</th><th class="n">On hand</th><th class="n hide-m">Avg cost (Rs)</th><th class="n">Stock value (Rs)</th><th class="n hide-m">Sale price (Rs)</th></tr></thead><tbody>${rows.map(({ x, s }) => `<tr class="click" data-item="${x.id}"><td><b>${U.esc(x.name)}</b>${x.sku ? `<small>${U.esc(x.sku)}</small>` : ''}</td><td class="n">${qtyCell(s.qty, x.unit)}</td><td class="n hide-m">${s.cost ? N(s.cost) : '—'}</td><td class="n ${s.value < 0 ? 'neg' : ''}">${N(s.value)}</td><td class="n hide-m">${N(x.price)}</td></tr>`).join('')}</tbody></table></div>`
          : q ? UI.empty('', 'No matching items', '', `<button class="btn sm" data-add2>${ic('plus')}Add “${U.esc(IQ.q.trim())}”</button>`) : UI.empty('', 'No items yet', 'Add the goods you buy and sell to track stock and cost.', `<button class="btn pri" data-add2>${ic('plus')}Add item</button>`);
        $$('[data-item]', root).forEach((r) => (r.onclick = () => A.go('item', r.dataset.item)));
        const a2 = $('[data-add2]', root); if (a2) a2.onclick = () => V.items.edit(null, { name: IQ.q.trim() });
      };
      $('[data-add]', root).onclick = () => V.items.edit(null);
      $('#it-q', root).oninput = (e) => { IQ.q = e.target.value; draw(); };
      draw();
    },

    /** Add or edit an item. Opening stock is offered when adding. */
    edit(id, { name = '', onSaved } = {}) {
      const b = bk(), it = id ? b.item(id) : null;
      let income = it?.income || st().prefs.defaultIncome;
      const incomeName = () => { const a = b.acc(income); return a ? `${U.esc(a.name)} <span class="faint">${a.code}</span>` : '<span class="ph-t">Select</span>'; };
      const s = UI.sheet({ title: it ? 'Edit item' : 'Add item', size: 'mid', body: `<form id="itf" class="qgrid" novalidate>
        <label class="f full" data-field="name"><span class="lab">Name</span><input class="in" id="itf-name" maxlength="60" value="${U.esc(it?.name || name)}" autocomplete="off" autofocus></label>
        <label class="f" data-field="sku"><span class="lab">SKU</span><input class="in" id="itf-sku" maxlength="30" value="${U.esc(it?.sku || '')}" autocomplete="off"></label>
        <label class="f" data-field="unit"><span class="lab">Unit</span><input class="in" id="itf-unit" maxlength="12" value="${U.esc(it?.unit || 'pcs')}" autocomplete="off"></label>
        <div class="f" data-field="price"><span class="lab">Sale price</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="itf-price" inputmode="decimal" placeholder="0" value="${it ? (it.price / 100).toFixed(it.price % 100 ? 2 : 0) : ''}"></span></div>
        <div class="f" data-field="income"><span class="lab">Income account</span><button type="button" class="pick" id="itf-income"><span>${incomeName()}</span>${ic('chev')}</button></div>
        ${it ? '' : `<label class="f" data-field="oqty"><span class="lab">Opening stock</span><input class="in" id="itf-oqty" inputmode="decimal" placeholder="0" autocomplete="off"></label>
        <div class="f" data-field="ocost"><span class="lab">Cost per unit</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="itf-ocost" inputmode="decimal" placeholder="0"></span></div>`}
      </form>`, foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-save>${ic('check')}${it ? 'Save' : 'Add'}</button>` });
      const ip = $('#itf-income', s.el);
      ip.onclick = () => UI.pickList(ip, { options: b.accountsOf('income').map((a) => ({ value: a.code, label: a.name, sub: String(a.code) })), value: income, onPick: (v) => { income = +v; ip.querySelector('span').innerHTML = incomeName(); } });
      const save = () => {
        UI.clearErrs(s.el); s.err('');
        const pv = $('#itf-price', s.el).value.trim(), price = pv ? U.toPaisa(pv) : 0;
        if (pv && !(Number.isSafeInteger(price) && price >= 0)) return UI.fieldErr(s.el, 'price', 'Invalid amount');
        const oq = $('#itf-oqty', s.el)?.value.trim(), qty = oq ? parseQty(oq) : 0;
        if (oq && !qty) return UI.fieldErr(s.el, 'oqty', 'Invalid quantity');
        const oc = $('#itf-ocost', s.el)?.value.trim(), cost = oc ? U.toPaisa(oc) : 0;
        if (qty && !(Number.isSafeInteger(cost) && cost >= 0)) return UI.fieldErr(s.el, 'ocost', 'Invalid amount');
        try {
          const saved = A.commit(it ? 'Edit item' : 'Add item', (bb) => {
            const x = bb.saveItem(id, { name: $('#itf-name', s.el).value, sku: $('#itf-sku', s.el).value, unit: $('#itf-unit', s.el).value, price, income });
            if (qty) bb.add({ kind: 'opening', date: U.today(), memo: 'Opening stock', input: { item: x.id, qty, cost, amount: 0 } });
            return x;
          }, { toast: it ? 'Saved' : 'Item added', undo: !it });
          s.close(); onSaved?.(saved);
        } catch (err) { if (!(err.field && UI.fieldErr(s.el, err.field, err.message))) s.err(err.message); }
      };
      $('[data-save]', s.el).onclick = save;
      $('#itf', s.el).onsubmit = (e) => { e.preventDefault(); save(); };
      $('#itf', s.el).onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); save(); } };
    },

    /** Count correction, damage or loss. */
    adjust(id) {
      const b = bk(), it = b.item(id), cur = b.itemStock(id);
      let dir = 'remove', date = U.today();
      const s = UI.sheet({ title: 'Adjust stock', size: 'mid', body: `<form id="adf" class="qgrid" novalidate>
        <div class="f full"><span class="lab"><span>${U.esc(it.name)}</span><span class="hint">On hand ${U.qty(cur.qty)} ${U.esc(it.unit)}</span></span><div class="seg full" id="adf-dir"><button type="button" data-v="remove" aria-pressed="true">Remove</button><button type="button" data-v="add" aria-pressed="false">Add</button></div></div>
        <label class="f" data-field="qty"><span class="lab">Quantity</span><input class="in" id="adf-qty" inputmode="decimal" placeholder="0" autocomplete="off" autofocus></label>
        <div class="f" data-field="cost" id="adf-costf" hidden><span class="lab">Cost per unit</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="adf-cost" inputmode="decimal" value="${cur.cost ? (Math.round(cur.cost) / 100).toFixed(2).replace(/\.00$/, '') : ''}"></span></div>
        <div class="f" data-field="date" id="adf-datef"><span class="lab">Date</span><button type="button" class="pick" id="adf-date">${ic('cal')}<span>${U.fmtDate(date)}</span>${ic('chev')}</button></div>
        <label class="f full"><span class="lab">Reason</span><input class="in" id="adf-memo" maxlength="140" placeholder="Damaged, count correction" autocomplete="off"></label>
      </form>`, foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-save>${ic('check')}Post</button>` });
      const seg = $('#adf-dir', s.el); UI.seg(seg);
      seg.addEventListener('click', (e) => { const x = e.target.closest('[data-v]'); if (!x) return; dir = x.dataset.v; $('#adf-costf', s.el).hidden = dir !== 'add'; });
      const dp = $('#adf-date', s.el);
      dp.onclick = () => UI.calendar(dp, { value: date, min: st().business.lockDate ? U.addDays(st().business.lockDate, 1) : undefined, onPick: (d) => { date = d; dp.querySelector('span').textContent = U.fmtDate(d); } });
      const save = () => {
        UI.clearErrs(s.el); s.err('');
        const qty = parseQty($('#adf-qty', s.el).value);
        if (!qty) return UI.fieldErr(s.el, 'qty', 'Required');
        const input = { item: id, qty: dir === 'add' ? qty : -qty };
        if (dir === 'add') { const c = U.toPaisa($('#adf-cost', s.el).value); if (!(Number.isSafeInteger(c) && c >= 0)) return UI.fieldErr(s.el, 'cost', 'Invalid amount'); input.cost = c; }
        try { A.commit('Stock adjustment', (bb) => bb.add({ kind: 'adjust', date, memo: $('#adf-memo', s.el).value, input }), { toast: `${it.name} ${dir === 'add' ? '+' : '−'}${U.qty(qty)}` }); s.close(); }
        catch (err) { if (!(err.field && UI.fieldErr(s.el, err.field, err.message))) s.err(err.message); }
      };
      $('[data-save]', s.el).onclick = save;
      $('#adf', s.el).onsubmit = (e) => { e.preventDefault(); save(); };
    },
  };

  V.item = {
    title: (id) => bk().item(id)?.name || 'Item',
    html(id) {
      const b = bk(), it = b.item(id);
      if (!it) return A.head('Not found', '', '', `<a class="crumb" href="#items">${ic('arrowL')}Items</a>`) + UI.empty('', 'This item no longer exists', '', '<a class="btn" href="#items">Items</a>');
      const s = b.itemStock(id), card = b.stockCard(id);
      const ms = U.monthStart(U.today()), sold = card.filter((r) => r.qty < 0 && r.e.kind === 'sale' && r.e.date >= ms).reduce((t, r) => t - r.qty, 0);
      return A.head(U.esc(it.name), [it.sku, it.unit, it.archived && 'Archived'].filter(Boolean).map(U.esc).join(' · '),
        `<button class="btn" data-edit>${ic('edit')}<span class="lbl">Edit</span></button><button class="btn" data-adjust>${ic('box')}<span class="lbl">Adjust stock</span></button><button class="btn icon" data-more aria-label="More">${ic('dots')}</button><button class="btn pri" data-buy>${ic('plus')}<span class="lbl">Purchase</span></button>`, `<a class="crumb" href="#items">${ic('arrowL')}Items</a>`) +
        `<div class="figs"><div class="lead ${s.qty < 0 ? 'owe' : ''}"><small>On hand</small><b>${U.qty(s.qty)} <span class="faint" style="font-size:14px;font-weight:450">${U.esc(it.unit)}</span></b></div><div><small>Avg cost</small><b>${s.cost ? M(s.cost) : '—'}</b></div><div><small>Stock value</small><b>${M(s.value)}</b></div><div><small>Sale price</small><b>${M(it.price)}</b></div><div><small>Sold this month</small><b>${U.qty(sold)}</b></div></div>
        <section class="card"><div class="ch"><h2>Stock card</h2></div>
        ${card.length ? `<div class="scroll"><table class="tbl list"><thead><tr><th>Date</th><th class="hide-m">No</th><th>Details</th><th class="n">In</th><th class="n">Out</th><th class="n">Balance</th><th class="n">Value (Rs)</th></tr></thead><tbody>${card.slice().reverse().map(({ e, qty, rq, rv }) => { const d = b.describe(e); return `<tr class="click" data-entry="${e.id}"><td style="white-space:nowrap">${U.fmtDate(e.date)}</td><td class="faint hide-m">#${e.no}</td><td><b>${U.esc(d.title)}</b><small>${U.esc(d.sub)}${d.who ? ' · ' + U.esc(d.who) : ''}</small></td><td class="n">${qty > 0 ? U.qty(qty) : ''}</td><td class="n">${qty < 0 ? U.qty(-qty) : ''}</td><td class="n">${qtyCell(rq)}</td><td class="n">${N(rv)}</td></tr>`; }).join('')}</tbody></table></div>` : UI.empty('', 'No stock movements yet', '', '<button class="btn sm" data-buy2>Record a purchase</button>')}</section>`;
    },
    bind(root, id) {
      const b = bk(), it = b.item(id); if (!it) return;
      $$('[data-entry]', root).forEach((r) => (r.onclick = () => A.openEntry?.(r.dataset.entry)));
      $('[data-edit]', root).onclick = () => V.items.edit(id);
      $('[data-adjust]', root).onclick = () => V.items.adjust(id);
      const buy = () => { const c = Math.round(b.itemStock(id).cost); A.setQuick({ ...A.freshQ('purchase'), rows: [{ item: id, qty: '', price: c ? (c / 100).toFixed(c % 100 ? 2 : 0) : '' }] }); A.go('entry'); };
      $('[data-buy]', root).onclick = buy; const b2 = $('[data-buy2]', root); if (b2) b2.onclick = buy;
      $('[data-more]', root).onclick = (e) => UI.menu(e.currentTarget, [
        { label: 'Sell', icon: 'arrowIn', run: () => { A.setQuick({ ...A.freshQ('sale'), mode: 'items', rows: [{ item: id, qty: '1', price: (it.price / 100).toFixed(it.price % 100 ? 2 : 0) }] }); A.go('entry'); } },
        { label: 'Inventory ledger', icon: 'ledger', run: () => V.ledger.openFor?.(C.inv) },
        '-',
        { label: it.archived ? 'Restore' : 'Archive', icon: 'archive', danger: !it.archived, run: () => { try { A.commit(it.archived ? 'Restore item' : 'Archive item', (bb) => bb.saveItem(id, { archived: !it.archived }), { toast: it.archived ? 'Restored' : 'Archived' }); } catch (err) { UI.toast(err.message, { error: true }); } } },
      ]);
    },
  };
})();
