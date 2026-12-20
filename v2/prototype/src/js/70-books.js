/* Shop Pro · books: receivables, payables, journal, ledger, chart of accounts, profit account, balance sheet */
(() => {
  const U = SP.util, UI = SP.ui, E = SP.engine, A = SP.app, { $, $$, ic } = UI;
  const V = A.views, C = E.C, M = (p, o) => U.money(p, o);
  const bk = () => A.book, st = () => A.s;
  const fy = () => st().business.fyStartMonth;

  // ===================================================================
  // Receivables & payables
  // ===================================================================
  function duesView(kind) {
    const isRec = kind === 'rec', code = isRec ? C.ar : C.ap;
    return {
      title: isRec ? 'Receivables' : 'Payables',
      html() {
        const b = bk(), rows = b.ageing(code), tot = rows.reduce((s, r) => s + r.total, 0);
        const buckets = [0, 1, 2, 3].map((i) => rows.reduce((s, r) => s + r.b[i], 0));
        const adv = st().people.map((p) => ({ p, v: b.balance(isRec ? C.custAdv : C.supAdv, { pid: p.id }) })).filter((x) => x.v > 0);
        const late = rows.filter((r) => r.days > 30).length;
        return A.head(isRec ? 'Receivables' : 'Payables', '', `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><a class="btn pri" href="#entry-${isRec ? 'receive' : 'pay'}">${ic(isRec ? 'arrowIn' : 'arrowOut')}<span class="lbl">${isRec ? 'Receive payment' : 'Make payment'}</span></a>`) +
          `<section class="kpis"><div class="kpi hero"><div class="kl">${isRec ? 'Receivable' : 'Payable'}</div><div class="kv">${M(tot)}</div><div class="kf">${U.plural(rows.length, isRec ? 'customer' : 'supplier')}</div></div>
          <div class="kpi"><div class="kl">Over 30 days</div><div class="kv ${late ? 'out-c' : ''}">${M(buckets[1] + buckets[2] + buckets[3])}</div><div class="kf">${U.plural(late, isRec ? 'customer' : 'supplier')}</div></div>
          <div class="kpi"><div class="kl">${isRec ? 'Advances received' : 'Advances paid'}</div><div class="kv">${M(adv.reduce((s, x) => s + x.v, 0))}</div><div class="kf">${U.plural(adv.length, isRec ? 'customer' : 'supplier')}</div></div>
          <div class="kpi"><div class="kl">Control account</div><div class="kv" style="font-size:17px">${code} ${isRec ? 'Receivables' : 'Payables'}</div><div class="kf"><button class="lnk" data-led>Open ledger ${ic('arrowR')}</button></div></div></section>
          <section class="card"><div class="ch"><h2>Ageing</h2></div>
          <div class="age">${['0–30 days', '31–60 days', '61–90 days', 'Over 90 days'].map((l, i) => `<div class="${i && buckets[i] ? 'hot' : ''}"><small>${l}</small><b>${M(buckets[i])}</b></div>`).join('')}</div>
          <div class="split" style="margin:14px 0 4px">${buckets.map((v, i) => `<i style="width:${tot ? (v / tot) * 100 : 0}%;background:${['var(--in)', 'var(--warn)', 'color-mix(in srgb,var(--out) 70%,var(--warn))', 'var(--out)'][i]}"></i>`).join('')}</div></section>
          <section class="card"><div class="ch"><h2>${isRec ? 'Customers' : 'Suppliers'}</h2></div>
          ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>${isRec ? 'Customer' : 'Supplier'}</th><th class="n hide-m">0–30</th><th class="n hide-m">31–60</th><th class="n hide-m">61–90</th><th class="n hide-m">90+</th><th class="n">Total (Rs)</th><th class="n">Oldest</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr class="click" data-p="${r.p.id}"><td><span class="who">${UI.avatar(r.p, 'sm')}<span><b>${U.esc(r.p.name)}</b><small>${r.last ? 'Last paid ' + U.fmtDate(r.last) : 'No payments'}</small></span></span></td>${r.b.map((v, i) => `<td class="n hide-m ${i && v ? 'neg' : ''}">${v ? U.n(v) : '<span class="faint">—</span>'}</td>`).join('')}<td class="n"><b>${U.n(r.total)}</b></td><td class="n"><span class="tag ${r.days > 60 ? 'out' : r.days > 30 ? 'warn' : ''}">${r.days}d</span></td><td class="n"><button class="btn sm" data-settle="${r.p.id}">${isRec ? 'Receive' : 'Pay'}</button></td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td>${buckets.map((v) => `<td class="n hide-m">${U.n(v)}</td>`).join('')}<td class="n">${U.n(tot)}</td><td></td><td></td></tr></tfoot></table></div>` : UI.empty('', 'Nothing outstanding')}</section>
          ${adv.length ? `<section class="card"><div class="ch"><h2>${isRec ? 'Advances received' : 'Advances paid'}</h2><span class="sub">Account ${isRec ? C.custAdv : C.supAdv}</span></div><div class="rows">${adv.map(({ p, v }) => `<a class="row" href="#person-${p.id}">${UI.avatar(p, 'sm')}<span class="main-t"><b>${U.esc(p.name)}</b></span><span class="amt">${M(v)}</span></a>`).join('')}</div></section>` : ''}`;
      },
      bind(root) {
        $$('tr[data-p]', root).forEach((r) => (r.onclick = (e) => { if (!e.target.closest('[data-settle]')) A.go('person', r.dataset.p); }));
        $$('[data-settle]', root).forEach((btn) => (btn.onclick = () => { A.setQuick({ ...A.freshQ(isRec ? 'receive' : 'pay'), person: btn.dataset.settle }); A.go('entry'); }));
        $('[data-led]', root).onclick = () => V.ledger.openFor(code);
        $('[data-csv]', root).onclick = () => A.csv(`${isRec ? 'receivables' : 'payables'}-${U.today()}.csv`, [['Person', '0-30', '31-60', '61-90', '90+', 'Total', 'Oldest (days)'], ...bk().ageing(code).map((r) => [r.p.name, ...r.b.map(A.rs), A.rs(r.total), r.days])]);
      },
    };
  }
  V.receivables = duesView('rec');
  V.payables = duesView('pay');

  // ===================================================================
  // Journal: the book of original entry + manual journal entries
  // ===================================================================
  const JR = { limit: 60 };
  V.journal = {
    title: 'Journal',
    html() {
      const b = bk(), r = A.period;
      const list = st().entries.filter((e) => e.date >= r.from && e.date <= r.to).sort((x, y) => (y.date !== x.date ? (y.date > x.date ? 1 : -1) : y.no - x.no));
      const dr = list.reduce((s, e) => s + e.lines.reduce((t, l) => t + (l.dr || 0), 0), 0);
      return A.head('Journal', '', A.periodBtn() + `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><button class="btn pri" data-new>${ic('plus')}<span class="lbl">Journal entry</span></button>`) +
        `<section class="card"><div class="ch"><h2>${U.plural(list.length, 'entry', 'entries')}</h2><span class="faint" style="font-size:12.5px">Dr ${M(dr)} = Cr ${M(dr)}</span></div>
        ${list.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Particulars</th><th class="n hide-m">L.F.</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th></tr></thead><tbody>${list.slice(0, JR.limit).map((e) => { const d = b.describe(e); return `<tr class="grp click" data-entry="${e.id}"><td style="color:var(--ink)">${U.fmtDate(e.date)}</td><td colspan="4" style="color:var(--ink)"><b style="font-weight:620">${U.esc(d.title)}</b> <span class="faint">· #${e.no} · ${d.label}</span>${d.locked ? ' ' + ic('lock', 'faint') : ''}</td></tr>` + e.lines.slice().sort((x, y) => (y.dr || 0) - (x.dr || 0)).map((l) => `<tr class="click" data-entry="${e.id}"><td></td><td${l.cr ? ' style="padding-left:34px"' : ''}>${l.cr ? 'To ' : ''}${U.esc(b.acc(l.acc).name)}${l.dr ? ' <span class="faint">Dr</span>' : ''}${l.pid ? `<small>${U.esc(b.pname(l.pid))}</small>` : ''}</td><td class="n hide-m faint">${l.acc}</td><td class="n">${l.dr ? U.n(l.dr) : ''}</td><td class="n">${l.cr ? U.n(l.cr) : ''}</td></tr>`).join(''); }).join('')}</tbody></table></div>${list.length > JR.limit ? `<button class="btn wide" data-more style="margin-top:12px">Show more (${list.length - JR.limit} left)</button>` : ''}` : UI.empty('', 'No entries in this period')}</section>`;
    },
    bind(root) {
      A.bindPeriod(root);
      $$('[data-entry]', root).forEach((r) => (r.onclick = () => A.openEntry(r.dataset.entry)));
      $('[data-new]', root).onclick = () => V.journal.open();
      const m = $('[data-more]', root); if (m) m.onclick = () => { JR.limit += 100; A.refresh(); };
      $('[data-csv]', root).onclick = () => { const b = bk(), r = A.period; A.csv(`journal-${r.from}-to-${r.to}.csv`, [['Entry', 'Date', 'Particulars', 'Account code', 'Account', 'Person', 'Debit', 'Credit'], ...st().entries.filter((e) => e.date >= r.from && e.date <= r.to).sort(U.by((e) => e.date + String(e.no).padStart(8, '0'))).flatMap((e) => e.lines.map((l) => [e.no, e.date, b.describe(e).title, l.acc, b.acc(l.acc).name, l.pid ? b.pname(l.pid) : '', l.dr ? A.rs(l.dr) : '', l.cr ? A.rs(l.cr) : '']))]); };
    },
    /** Journal entry editor. Pass an existing journal entry to edit, or one with id null to copy. */
    open(entry) {
      const b = bk(), editing = entry?.id;
      let date = entry?.date || U.today(), memo = entry?.memo || '';
      let lines = entry?.lines?.length ? entry.lines.map((l) => ({ acc: l.acc, pid: l.pid || '', dr: l.dr ? U.num(l.dr).replace(/,/g, '') : '', cr: l.cr ? U.num(l.cr).replace(/,/g, '') : '' })) : [{ acc: '', pid: '', dr: '', cr: '' }, { acc: '', pid: '', dr: '', cr: '' }];
      const s = UI.sheet({ title: editing ? `Edit journal entry #${entry.no}` : 'New journal entry', size: 'wide',
        body: `<div class="fgrid" style="margin-bottom:16px"><div class="f" data-field="date"><span class="lab">Date</span><button type="button" class="pick" id="j-date">${ic('cal')}<span></span>${ic('chev')}</button></div><label class="f"><span class="lab">Narration</span><input class="in" id="j-memo" maxlength="140" value="${U.esc(memo)}"></label></div>
        <div class="jh"><span>Account</span><span>Person</span><span>Debit</span><span>Credit</span><span></span></div><div id="j-lines"></div>
        <button type="button" class="btn ghost sm" data-addline>${ic('plus')}Add line</button><div class="jtot" id="j-tot"></div>`,
        foot: `${editing ? `<button class="btn danger grow" data-del>${ic('trash')}Delete</button>` : ''}<button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-post>${ic('check')}${editing ? 'Save changes' : 'Post entry'}</button>` });
      const accOpts = () => E.TYPE_ORDER.flatMap((t) => b.accountsOf(t).map((a) => ({ value: a.code, label: a.name, sub: String(a.code), group: E.TYPES[t].label })));
      const totals = () => { let d = 0, c = 0; for (const l of lines) { d += U.toPaisa(l.dr) || 0; c += U.toPaisa(l.cr) || 0; } return { d, c }; };
      const paintTot = () => { const { d, c } = totals(); $('#j-tot', s.el).innerHTML = `<span>Debits <b>${M(d)}</b> · Credits <b>${M(c)}</b></span>${d && d === c ? `<span class="ok">${ic('check')}Balanced</span>` : d || c ? `<span class="no">Off by ${M(Math.abs(d - c))}</span>` : ''}`; };
      const draw = () => {
        $('#j-date span', s.el).textContent = U.fmtDate(date);
        $('#j-lines', s.el).innerHTML = lines.map((l, i) => { const a = b.acc(l.acc); return `<div class="jl" data-i="${i}"><button type="button" class="pick" data-acc>${a ? `<span>${U.esc(a.name)} <span class="faint">${a.code}</span></span>` : '<span class="ph-t">Choose account</span>'}${ic('chev')}</button>${a?.control ? `<button type="button" class="pick" data-pid>${l.pid ? `<span>${U.esc(b.pname(l.pid))}</span>` : `<span class="ph-t">Choose ${a.control}</span>`}${ic('chev')}</button>` : '<span class="hint" style="align-self:center;padding-left:4px">—</span>'}<input class="in" data-dr inputmode="decimal" placeholder="0" value="${U.esc(l.dr)}" aria-label="Debit"><input class="in" data-cr inputmode="decimal" placeholder="0" value="${U.esc(l.cr)}" aria-label="Credit"><button type="button" class="iconbtn" data-rm aria-label="Remove line" ${lines.length <= 2 ? 'disabled style="opacity:.3"' : ''}>${ic('x')}</button></div>`; }).join('');
        paintTot();
        $$('.jl', s.el).forEach((row) => {
          const i = +row.dataset.i, l = lines[i];
          $('[data-acc]', row).onclick = (e) => UI.pickList(e.currentTarget, { options: accOpts(), value: l.acc, search: true, placeholder: 'Search accounts', onPick: (v) => { l.acc = +v; if (!b.acc(v).control) l.pid = ''; draw(); } });
          const pp = $('[data-pid]', row); if (pp) pp.onclick = () => UI.pickList(pp, { options: st().people.filter((p) => p.kind === b.acc(l.acc).control && !p.archived).map((p) => ({ value: p.id, label: p.name })), value: l.pid, search: true, onPick: (v) => { l.pid = v; draw(); } });
          const dr = $('[data-dr]', row), cr = $('[data-cr]', row);
          dr.oninput = () => { l.dr = dr.value; if (l.dr) { l.cr = ''; cr.value = ''; } autofill(i); paintTot(); };
          cr.oninput = () => { l.cr = cr.value; if (l.cr) { l.dr = ''; dr.value = ''; } autofill(i); paintTot(); };
          $('[data-rm]', row).onclick = () => { lines.splice(i, 1); draw(); };
        });
      };
      // with two lines, mirror the amount on the other side
      const autofill = (i) => { if (lines.length !== 2) return; const o = lines[1 - i], l = lines[i], row = $$('.jl', s.el)[1 - i]; if (l.dr) { o.cr = l.dr; o.dr = ''; } else if (l.cr) { o.dr = l.cr; o.cr = ''; } $('[data-dr]', row).value = o.dr; $('[data-cr]', row).value = o.cr; };
      $('#j-memo', s.el).oninput = (e) => (memo = e.target.value);
      $('#j-date', s.el).onclick = (e) => UI.calendar(e.currentTarget, { value: date, onPick: (d) => { date = d; draw(); } });
      $('[data-addline]', s.el).onclick = () => { const { d, c } = totals(); lines.push({ acc: '', pid: '', dr: c > d ? ((c - d) / 100).toString() : '', cr: d > c ? ((d - c) / 100).toString() : '' }); draw(); $$('.jl [data-acc]', s.el).pop().click(); };
      const post = () => {
        s.err('');
        for (const l of lines) { if ((l.dr && !U.validPaisa(U.toPaisa(l.dr))) || (l.cr && !U.validPaisa(U.toPaisa(l.cr)))) return s.err('Amounts must be positive, with up to 2 decimals'); if ((l.dr || l.cr) && !l.acc) return s.err('Choose an account on every line with an amount'); }
        const draft = { kind: 'journal', date, memo: memo || 'Journal entry', lines: lines.filter((l) => l.acc && (l.dr || l.cr)).map((l) => ({ acc: l.acc, pid: l.pid || undefined, dr: l.dr ? U.toPaisa(l.dr) : 0, cr: l.cr ? U.toPaisa(l.cr) : 0 })) };
        try { A.commit(editing ? 'Edit journal entry' : 'Journal entry', (bb) => (editing ? bb.update(entry.id, draft) : bb.add(draft)), { toast: editing ? 'Journal entry saved' : 'Journal entry posted' }); s.close(); } catch (err) { s.err(err.message); }
      };
      $('[data-post]', s.el).onclick = post;
      const del = $('[data-del]', s.el); if (del) del.onclick = () => { s.close(); A.deleteEntry(entry.id); };
      draw();
    },
  };

  // ===================================================================
  // Ledger
  // ===================================================================
  const LG = { code: C.cash, pid: '', from: '', to: '' };
  V.ledger = {
    title: 'Ledger',
    openFor(code, pid = '') { Object.assign(LG, { code, pid }); A.go('ledger'); },
    html() {
      const b = bk(), r = { from: LG.from || A.period.from, to: LG.to || A.period.to };
      const combined = LG.code === 'P', a = combined ? null : b.acc(LG.code);
      const name = combined ? `${b.pname(LG.pid)} · all accounts` : `${a.code} · ${a.name}${LG.pid ? ' · ' + b.pname(LG.pid) : ''}`;
      const lg = b.ledger({ code: LG.code, pid: LG.pid, ...r });
      const side = (v) => { if (!v) return ''; const dr = combined ? v > 0 : (E.normalOf(a) === 'dr') === v > 0; return `<span class="dr-cr">${dr ? 'Dr' : 'Cr'}</span>`; };
      const kind = combined ? 'Person' : E.TYPES[a.type].one;
      return A.head('Ledger', '', `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><button class="btn" data-print>${ic('print')}<span class="lbl">Print</span></button>`) +
        `<section class="card"><div class="fgrid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)"><div class="f"><span class="lab">Account</span><button class="pick" id="lg-acc">${ic('ledger')}<span>${U.esc(name)}</span>${ic('chev')}</button></div><div class="f"><span class="lab">Period</span><button class="pick" id="lg-period">${ic('cal')}<span>${UI.periodLabel(r, fy())}</span>${ic('chev')}</button></div></div></section>
        <section class="card"><div class="ch"><div><h2>${U.esc(name)}</h2><p class="sub">${U.fmtDate(r.from)} – ${U.fmtDate(r.to)} · ${U.plural(lg.rows.length, 'line')}</p></div><span class="tag">${kind}${!combined && a.control ? ' · control account' : ''}</span></div>
        <div class="figs" style="margin-bottom:16px"><div><small>Opening balance</small><b>${M(Math.abs(lg.open))}${side(lg.open)}</b></div><div><small>Debits</small><b>${M(lg.dr)}</b></div><div><small>Credits</small><b>${M(lg.cr)}</b></div><div class="lead"><small>Closing balance</small><b>${M(Math.abs(lg.close))}${side(lg.close)}</b></div></div>
        ${lg.rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Particulars</th><th class="n hide-m">Entry</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th><th class="n">Balance (Rs)</th></tr></thead><tbody><tr><td>${U.fmtDate(r.from)}</td><td class="mut">Opening balance</td><td class="hide-m"></td><td></td><td></td><td class="n">${U.n(Math.abs(lg.open))}${side(lg.open)}</td></tr>${lg.rows.map(({ e, l, bal }) => { const other = e.lines.filter((x) => x !== l && (l.dr ? x.cr : x.dr)).map((x) => b.acc(x.acc).name); return `<tr class="click" data-entry="${e.id}"><td>${U.fmtDate(e.date)}</td><td>${l.dr ? 'To' : 'By'} ${U.esc(other.slice(0, 2).join(', ') || b.describe(e).title)}<small>${U.esc(b.describe(e).title)}${combined ? ' · ' + U.esc(b.acc(l.acc).name) : l.pid && !LG.pid ? ' · ' + U.esc(b.pname(l.pid)) : ''}</small></td><td class="n hide-m faint">#${e.no}</td><td class="n">${l.dr ? U.n(l.dr) : ''}</td><td class="n">${l.cr ? U.n(l.cr) : ''}</td><td class="n"><b style="font-weight:600">${U.n(Math.abs(bal))}</b>${side(bal)}</td></tr>`; }).join('')}</tbody><tfoot><tr><td></td><td>Closing balance</td><td class="hide-m"></td><td class="n">${U.n(lg.dr)}</td><td class="n">${U.n(lg.cr)}</td><td class="n">${U.n(Math.abs(lg.close))}${side(lg.close)}</td></tr></tfoot></table></div>` : UI.empty('', 'No entries in this period')}</section>`;
    },
    bind(root) {
      const b = bk();
      $('#lg-acc', root).onclick = (e) => UI.pickList(e.currentTarget, { search: true, placeholder: 'Search accounts and people', value: LG.code + '|' + LG.pid, options: [
        ...E.TYPE_ORDER.flatMap((t) => b.accountsOf(t, true).flatMap((a) => [{ value: a.code + '|', label: a.name, sub: String(a.code), group: E.TYPES[t].label }, ...(a.control ? st().people.filter((p) => p.kind === a.control).map((p) => ({ value: a.code + '|' + p.id, label: `${a.name} · ${p.name}`, sub: String(a.code), group: E.TYPES[t].label })) : [])])),
        ...st().people.map((p) => ({ value: 'P|' + p.id, label: p.name, sub: p.kind, group: 'People (all accounts)' })),
      ], onPick: (v) => { const [c, p] = v.split('|'); LG.code = c === 'P' ? 'P' : +c; LG.pid = p || ''; A.refresh(); } });
      $('#lg-period', root).onclick = (e) => UI.periodPicker(e.currentTarget, { value: { from: LG.from || A.period.from, to: LG.to || A.period.to }, fy: fy(), onPick: (r) => { LG.from = r.from; LG.to = r.to; A.refresh(); } });
      $$('[data-entry]', root).forEach((r) => (r.onclick = () => A.openEntry(r.dataset.entry)));
      const data = () => b.ledger({ code: LG.code, pid: LG.pid, from: LG.from || A.period.from, to: LG.to || A.period.to });
      const title = () => $('.card .ch h2', root).textContent;
      $('[data-csv]', root).onclick = () => { const lg = data(); A.csv(`ledger-${String(LG.code)}${LG.pid ? '-' + LG.pid : ''}.csv`, [['Ledger', title()], ['Opening balance', A.rs(lg.open)], ['Date', 'Entry', 'Particulars', 'Debit', 'Credit', 'Balance'], ...lg.rows.map(({ e, l, bal }) => [e.date, e.no, b.describe(e).title, l.dr ? A.rs(l.dr) : '', l.cr ? A.rs(l.cr) : '', A.rs(bal)]), ['Closing balance', '', '', A.rs(lg.dr), A.rs(lg.cr), A.rs(lg.close)]]); };
      $('[data-print]', root).onclick = () => { const lg = data(); A.print(`Ledger · ${title()}`, `<table><thead><tr><th>Date</th><th>Particulars</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th><th class="n">Balance (Rs)</th></tr></thead><tbody><tr><td></td><td>Opening balance</td><td></td><td></td><td class="n">${U.n(lg.open)}</td></tr>${lg.rows.map(({ e, l, bal }) => `<tr><td>${U.fmtDate(e.date)}</td><td>${U.esc(b.describe(e).title)} <small>#${e.no}</small></td><td class="n">${l.dr ? U.n(l.dr) : ''}</td><td class="n">${l.cr ? U.n(l.cr) : ''}</td><td class="n">${U.n(bal)}</td></tr>`).join('')}</tbody><tfoot><tr><td></td><td>Closing balance</td><td class="n">${U.n(lg.dr)}</td><td class="n">${U.n(lg.cr)}</td><td class="n">${U.n(lg.close)}</td></tr></tfoot></table>`); };
    },
  };

  // ===================================================================
  // Chart of accounts
  // ===================================================================
  const CO = { q: '', arch: false };
  V.accounts = {
    title: 'Chart of accounts',
    html() {
      const b = bk(), q = CO.q.trim().toLowerCase();
      const n = st().accounts.filter((a) => !a.archived).length, na = st().accounts.length - n;
      const groups = E.TYPE_ORDER.map((t) => {
        const list = b.accountsOf(t, true).filter((a) => (CO.arch || !a.archived) && (!q || (a.name + ' ' + a.code + ' ' + (a.group || '')).toLowerCase().includes(q)));
        if (!list.length) return '';
        const isPL = t === 'income' || t === 'expense', range = isPL ? { from: U.fyStart(U.today(), fy()), to: U.today(), noClose: true } : {};
        const val = (a) => b.balance(a.code, range);
        const total = t === 'equity' ? list.reduce((s, a) => s + (a.sys === 'drawings' ? -val(a) : val(a)), 0) : list.reduce((s, a) => s + val(a), 0);
        return `<tr class="grp"><td colspan="3">${E.TYPES[t].label} <span class="faint" style="font-weight:500">${E.TYPES[t].range[0]}–${E.TYPES[t].range[1]}${isPL ? ' · ' + U.fyLabel(U.today(), fy()) : ''}</span></td><td class="n">${U.n(total)}</td><td></td></tr>` + list.map((a) => {
          const kids = a.control ? st().people.filter((p) => p.kind === a.control).map((p) => ({ p, v: b.balance(a.code, { pid: p.id }) })).filter((x) => x.v) : [];
          return `<tr class="click ${a.archived ? 'arch' : ''}" data-led="${a.code}"><td class="code">${a.code}</td><td><span class="who">${U.esc(a.name)}${a.sys ? `<span class="faint" title="System account">${ic('lock')}</span>` : ''}${a.archived ? '<span class="tag warn">Archived</span>' : ''}${kids.length ? `<button class="lnk" data-kids="${a.code}" aria-expanded="false">${U.plural(kids.length, a.control)}${ic('chev')}</button>` : ''}</span></td><td class="hide-m mut">${U.esc(a.group || '')}</td><td class="n ${val(a) < 0 ? 'neg' : ''}">${U.n(val(a))}</td><td class="n" style="width:44px"><button class="iconbtn rowact" data-edit="${a.code}" aria-label="Edit ${U.esc(a.name)}" title="Edit">${ic('edit')}</button></td></tr>` +
            kids.map(({ p, v }) => `<tr class="click kid" data-kid-of="${a.code}" data-person="${p.id}" hidden><td></td><td><span class="who" style="padding-left:18px">${UI.avatar(p, 'xs')}${U.esc(p.name)}</span></td><td class="hide-m mut">${p.kind[0].toUpperCase() + p.kind.slice(1)}</td><td class="n mut">${U.n(v)}</td><td></td></tr>`).join('');
        }).join('');
      }).join('');
      return A.head('Chart of accounts', `${n} accounts${na ? ` · ${na} archived` : ''}`, `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><button class="btn pri" data-add>${ic('plus')}<span class="lbl">Add account</span></button>`) +
        `<div class="ptabs"><label class="searchbox">${ic('search')}<input data-search id="co-q" placeholder="Search" value="${U.esc(CO.q)}" aria-label="Search accounts"></label>${na ? `<label class="switch"><input type="checkbox" id="co-arch" ${CO.arch ? 'checked' : ''}><i></i>Show archived</label>` : ''}</div>
        <section class="card" id="co-body">${groups ? `<div class="scroll"><table class="tbl list rwd coa-t"><thead><tr><th>Code</th><th>Account</th><th class="hide-m">Group</th><th class="n">Balance (Rs)</th><th></th></tr></thead><tbody>${groups}</tbody></table></div>` : UI.empty('', 'No match')}</section>`;
    },
    bind(root) {
      let t; $('#co-q', root).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { CO.q = e.target.value; const y = scrollY; A.refresh(); scrollTo(0, y); const i = $('#co-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 150); };
      const arch = $('#co-arch', root); if (arch) arch.onchange = () => { CO.arch = arch.checked; A.refresh(); };
      $('[data-add]', root).onclick = () => V.accounts.edit();
      $$('[data-edit]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); V.accounts.edit(+b.dataset.edit); }));
      $$('[data-kids]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', open); $$(`[data-kid-of="${b.dataset.kids}"]`, root).forEach((r) => (r.hidden = !open)); }));
      $$('tr[data-led]', root).forEach((r) => (r.onclick = () => V.ledger.openFor(+r.dataset.led)));
      $$('tr[data-person]', root).forEach((r) => (r.onclick = () => A.go('person', r.dataset.person)));
      $('[data-csv]', root).onclick = () => A.csv(`chart-of-accounts-${U.today()}.csv`, [['Code', 'Account', 'Type', 'Group', 'Balance (PKR)', 'Status'], ...st().accounts.map((a) => [a.code, a.name, E.TYPES[a.type].one, a.group || '', A.rs(bk().balance(a.code)), a.archived ? 'Archived' : 'Active'])]);
    },
    edit(code, { type = 'income', name = '', onSaved } = {}) {
      const b = bk(), a = code ? b.acc(code) : null;
      let ty = a?.type || type, bank = !!a?.bank;
      const used = a && st().entries.some((e) => e.lines.some((l) => l.acc === a.code));
      const kinds = [['income', 'Income'], ['expense', 'Expense'], ['bank', 'Cash / bank'], ['asset', 'Asset'], ['liability', 'Liability'], ['equity', 'Equity']];
      const s = UI.sheet({ title: a ? 'Edit account' : 'Add account', sub: a ? `${a.code} · ${E.TYPES[a.type].one}` : '', size: 'mid',
        body: `<form id="af" class="qform" novalidate><label class="f" data-field="name"><span class="lab">Account name</span><input class="in" id="af-name" maxlength="60" value="${U.esc(a?.name || name)}" autocomplete="off" autofocus></label>
        ${a ? `<div class="inset"><div class="srow" style="padding:0"><div><b>${E.TYPES[a.type].label}</b><small>Normal balance: ${E.normalOf(a) === 'dr' ? 'Debit' : 'Credit'}${used ? ' · has entries' : ''}</small></div><b style="font-variant-numeric:tabular-nums">${M(b.balance(a.code))}</b></div></div>` : `<div class="f"><span class="lab">Type</span><div class="chips" id="af-type">${kinds.map(([k, l]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${k === (bank ? 'bank' : ty)}">${l}</button>`).join('')}</div></div>`}
        </form>`,
        foot: `${a && !a.sys ? `<button class="btn ghost grow" data-arch>${ic('archive')}${a.archived ? 'Restore' : 'Archive'}</button>` : ''}<button class="btn ghost" data-close>Cancel</button><button class="btn pri" data-save>${ic('check')}${a ? 'Save' : 'Add account'}</button>` });
      const paint = () => {};
      $('#af-type', s.el)?.addEventListener('click', (e) => { const c = e.target.closest('[data-v]'); if (!c) return; $$('#af-type .chip', s.el).forEach((x) => x.setAttribute('aria-pressed', x === c)); bank = c.dataset.v === 'bank'; ty = bank ? 'asset' : c.dataset.v; paint(); });
      paint();
      const save = () => {
        UI.clearErrs(s.el); s.err('');
        const nm = $('#af-name', s.el).value;
        try { const out = A.commit(a ? 'Edit account' : 'Add account', (bb) => (a ? bb.updateAccount(a.code, { name: nm }) : bb.addAccount({ name: nm, type: ty, bank })), { toast: a ? 'Account saved' : `${nm.trim()} added`, undo: !a }); s.close(); onSaved?.(out); }
        catch (err) { if (!(err.field && UI.fieldErr(s.el, err.field, err.message))) s.err(err.message); }
      };
      $('[data-save]', s.el).onclick = save;
      $('#af', s.el).onsubmit = (e) => { e.preventDefault(); save(); };
      $('#af-name', s.el).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
      const ar = $('[data-arch]', s.el); if (ar) ar.onclick = () => { try { A.commit(a.archived ? 'Restore account' : 'Archive account', (bb) => bb.updateAccount(a.code, { archived: !a.archived }), { toast: a.archived ? 'Restored' : 'Archived' }); s.close(); } catch (err) { s.err(err.message); } };
    },
  };

  // ===================================================================
  // Profit account (P&L) with closing
  // ===================================================================
  V.profit = {
    title: 'Profit account',
    html() {
      const b = bk(), r = A.period, prev = U.prevPeriod(r);
      const p = b.pnl(r), w = b.pnl(prev), lock = st().business.lockDate;
      const pa = b.balance(C.profit), closes = st().entries.filter((e) => e.kind === 'close').sort(U.by((e) => e.date));
      const pct = (a, z, good = 1) => { if (!z) return ''; const v = Math.round(((a - z) / Math.abs(z)) * 100); return `<span class="delta ${(v >= 0) === (good > 0) ? '' : 'down'}" title="vs ${U.fmtDate(prev.from, { short: true })} – ${U.fmtDate(prev.to, { short: true })}">${v >= 0 ? '+' : '−'}${Math.abs(v)}%</span>`; };
      const block = (rows, tot) => rows.map((x) => `<tr class="click" data-led="${x.a.code}"><td class="code">${x.a.code}</td><td>${U.esc(x.a.name)}</td><td class="n mut hide-m">${tot ? Math.round((x.v / tot) * 100) + '%' : ''}</td><td class="n">${U.n(x.v)}</td></tr>`).join('') || '<tr><td></td><td class="faint">None in this period</td><td class="hide-m"></td><td></td></tr>';
      const suggest = U.addDays(U.monthStart(U.today()), -1);
      return A.head('Profit account', '', A.periodBtn() + `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><button class="btn" data-print>${ic('print')}<span class="lbl">Print</span></button>`) +
        `<section class="kpis"><div class="kpi"><div class="kl">Income</div><div class="kv in-c">${M(p.ti)}</div><div class="kf"><span>${pct(p.ti, w.ti)}</span></div></div><div class="kpi"><div class="kl">Expenses</div><div class="kv out-c">${M(p.te)}</div><div class="kf"><span>${pct(p.te, w.te, -1)}</span></div></div>
        <div class="kpi hero"><div class="kl">${p.net >= 0 ? 'Net profit' : 'Net loss'}</div><div class="kv">${M(p.net)}</div><div class="kf"><span>${p.ti ? Math.round((p.net / p.ti) * 100) + '% of income' : ''}</span></div></div><div class="kpi"><div class="kl">Profit account · ${C.profit}</div><div class="kv">${M(pa)}</div><div class="kf"><span>${lock ? 'Closed through ' + U.fmtDate(lock, { short: true }) : 'No periods closed'}</span></div></div></section>
        <div class="grid g21"><section class="card"><div class="ch"><h2>Profit &amp; loss</h2><span class="mut" style="font-size:12.5px">${U.fmtDate(r.from)} – ${U.fmtDate(r.to)}</span></div>
        <table class="tbl list stmt-t"><thead><tr><th>Code</th><th>Account</th><th class="n hide-m">Share</th><th class="n">Amount (Rs)</th></tr></thead><tbody><tr class="grp"><td colspan="4">Income</td></tr>${block(p.income, p.ti)}<tr class="subt"><td></td><td>Total income</td><td class="hide-m"></td><td class="n">${U.n(p.ti)}</td></tr><tr class="grp"><td colspan="4">Expenses</td></tr>${block(p.expense, p.te)}<tr class="subt"><td></td><td>Total expenses</td><td class="hide-m"></td><td class="n">${U.n(p.te)}</td></tr></tbody><tfoot><tr class="final"><td></td><td>${p.net >= 0 ? 'Net profit' : 'Net loss'}</td><td class="hide-m"></td><td class="n ${p.net < 0 ? 'neg' : ''}">${U.n(p.net)}</td></tr></tfoot></table></section>
        <section class="card"><div class="ch"><h2>Close the books</h2></div>
        
        <dl class="kv-row" style="margin-bottom:14px"><dt>Unclosed profit</dt><dd class="n">${M(b.balanceSheet(U.today()).current)}</dd><dt>Profit account</dt><dd class="n">${M(pa)}</dd><dt>Closed through</dt><dd class="n">${lock ? U.fmtDate(lock) : '—'}</dd></dl>
        <div class="f" style="margin-bottom:12px"><span class="lab">Close through</span><button class="pick" id="cl-date">${ic('cal')}<span>${U.fmtDate(lock && suggest <= lock ? U.today() : suggest)}</span>${ic('chev')}</button></div>
        <button class="btn pri wide" data-close-books>${ic('lock')}Close books</button>
        ${lock ? `<button class="btn ghost wide" data-reopen style="margin-top:8px">${ic('unlock')}Reopen ${U.fmtDate(lock, { short: true })}</button>` : ''}
        ${closes.length ? `<div class="rows" style="margin-top:14px">${closes.slice().reverse().map((e) => `<button class="row" data-entry="${e.id}"><span class="tico">${ic('lock')}</span><span class="main-t"><b>Closed through ${U.fmtDate(e.date)}</b><small>#${e.no} · moved ${M(Math.abs(e.lines.find((l) => l.acc === C.profit)?.cr || -(e.lines.find((l) => l.acc === C.profit)?.dr || 0)))}</small></span></button>`).join('')}</div>` : ''}</section></div>`;
    },
    bind(root) {
      const b = bk(), lock = st().business.lockDate, suggest = U.addDays(U.monthStart(U.today()), -1);
      let closeDate = lock && suggest <= lock ? U.today() : suggest;
      A.bindPeriod(root); UI.grow(root);
      $$('[data-led]', root).forEach((x) => (x.onclick = () => V.ledger.openFor(+x.dataset.led)));
      $$('[data-entry]', root).forEach((x) => (x.onclick = () => A.openEntry(x.dataset.entry)));
      const cd = $('#cl-date', root); cd.onclick = () => UI.calendar(cd, { value: closeDate, min: lock ? U.addDays(lock, 1) : undefined, onPick: (d) => { closeDate = d; $('span', cd).textContent = U.fmtDate(d); } });
      $('[data-close-books]', root).onclick = async () => {
        const ok = await UI.confirm({ title: `Close books through ${U.fmtDate(closeDate)}?`, text: `Income and expense balances move to the Profit account. Entries up to this date are locked.`, ok: 'Close books' });
        if (!ok) return;
        try { A.commit('Close books', (bb) => bb.closeThrough(closeDate), { toast: `Books closed through ${U.fmtDate(closeDate)}` }); } catch (err) { UI.toast(err.message, { error: true }); }
      };
      const ro = $('[data-reopen]', root); if (ro) ro.onclick = async () => { if (await UI.confirm({ title: 'Reopen the books?', text: `Removes the closing entry of ${U.fmtDate(lock)}.`, ok: 'Reopen' })) { try { A.commit('Reopen books', (bb) => bb.reopen(), { toast: 'Books reopened' }); } catch (err) { UI.toast(err.message, { error: true }); } } };
      const data = () => b.pnl(A.period);
      $('[data-csv]', root).onclick = () => { const p = data(); A.csv(`profit-and-loss-${A.period.from}-to-${A.period.to}.csv`, [['Profit & loss', A.period.from, A.period.to], [], ['Income'], ...p.income.map((x) => [x.a.code, x.a.name, A.rs(x.v)]), ['', 'Total income', A.rs(p.ti)], [], ['Expenses'], ...p.expense.map((x) => [x.a.code, x.a.name, A.rs(x.v)]), ['', 'Total expenses', A.rs(p.te)], [], ['', 'Net profit', A.rs(p.net)]]); };
      $('[data-print]', root).onclick = () => { const p = data(); const rows = (l) => l.map((x) => `<tr><td>${U.esc(x.a.name)}</td><td class="n">${U.n(x.v)}</td></tr>`).join(''); A.print(`Profit & loss · ${U.fmtDate(A.period.from)} – ${U.fmtDate(A.period.to)}`, `<table><thead><tr><th>Income</th><th class="n">Amount</th></tr></thead><tbody>${rows(p.income)}</tbody><tfoot><tr><td>Total income</td><td class="n">${U.n(p.ti)}</td></tr></tfoot></table><br><table><thead><tr><th>Expenses</th><th class="n">Amount</th></tr></thead><tbody>${rows(p.expense)}</tbody><tfoot><tr><td>Total expenses</td><td class="n">${U.n(p.te)}</td></tr><tr><td>Net profit</td><td class="n">${U.n(p.net)}</td></tr></tfoot></table>`); };
    },
  };

  // ===================================================================
  // Balance sheet + trial balance
  // ===================================================================
  const BS = { tab: 'bs', to: '' };
  V.balance = {
    title: 'Balance sheet',
    html() {
      const b = bk(), to = BS.to || U.today();
      const tabs = `<div class="seg" id="bs-tab"><button data-t="bs" aria-pressed="${BS.tab === 'bs'}">Balance sheet</button><button data-t="tb" aria-pressed="${BS.tab === 'tb'}">Trial balance</button></div>`;
      const asOf = `<button class="pick" id="bs-to" style="width:auto;min-height:36px;background:var(--s1);box-shadow:var(--shadow)">${ic('cal')}<span>As of ${U.fmtDate(to)}</span>${ic('chev')}</button>`;
      const head = A.head(BS.tab === 'bs' ? 'Balance sheet' : 'Trial balance', '', asOf + `<button class="btn" data-csv>${ic('dl')}<span class="lbl">Export</span></button><button class="btn" data-print>${ic('print')}<span class="lbl">Print</span></button>`) + `<div style="margin-bottom:16px">${tabs}</div>`;
      if (BS.tab === 'tb') {
        const tb = b.trialBalance(to), ok = tb.dr === tb.cr;
        return head + `<section class="card"><div class="scroll"><table class="tbl"><thead><tr><th>Code</th><th>Account</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th></tr></thead><tbody>${E.TYPE_ORDER.map((t) => { const rs = tb.rows.filter((x) => x.a.type === t); return rs.length ? `<tr class="grp"><td colspan="4">${E.TYPES[t].label}</td></tr>` + rs.map((x) => `<tr class="click" data-led="${x.a.code}"><td class="code">${x.a.code}</td><td>${U.esc(x.a.name)}</td><td class="n">${x.dr ? U.n(x.dr) : ''}</td><td class="n">${x.cr ? U.n(x.cr) : ''}</td></tr>`).join('') : ''; }).join('')}</tbody><tfoot><tr><td></td><td>Total</td><td class="n">${U.n(tb.dr)}</td><td class="n">${U.n(tb.cr)}</td></tr></tfoot></table></div><p class="check ${ok ? '' : 'bad'}">${ic(ok ? 'check' : 'info')}${ok ? 'Balanced' : 'Difference ' + M(Math.abs(tb.dr - tb.cr))}</p></section>`;
      }
      const s = b.balanceSheet(to);
      const row = (a, v) => `<tr class="click" data-led="${a.code}"><td class="code">${a.code}</td><td>${U.esc(a.name)}</td><td class="n ${v < 0 ? 'neg' : ''}">${U.n(v)}</td></tr>`;
      const grp = (t, list) => (list.length ? `<tr class="grp"><td colspan="3">${t}</td></tr>${list.map((x) => row(x.a, x.v)).join('')}<tr class="subt"><td></td><td>Total ${t.toLowerCase()}</td><td class="n">${U.n(list.reduce((z, x) => z + x.v, 0))}</td></tr>` : '');
      const groups = ['Cash & bank', 'Receivables', 'Advances paid', 'Fixed assets'];
      const head3 = '<thead><tr><th>Code</th><th>Account</th><th class="n">Amount (Rs)</th></tr></thead>';
      return head + `<div class="grid g2"><section class="card"><div class="ch"><h2>Assets</h2></div><table class="tbl list stmt-t">${head3}<tbody>${groups.map((g) => grp(g, s.assets.filter((x) => x.a.group === g))).join('')}${grp('Other assets', s.assets.filter((x) => !groups.includes(x.a.group)))}</tbody><tfoot><tr class="final"><td></td><td>Total assets</td><td class="n">${U.n(s.ta)}</td></tr></tfoot></table></section>
        <section class="card"><div class="ch"><h2>Liabilities &amp; equity</h2></div><table class="tbl list stmt-t">${head3}<tbody>${grp('Liabilities', s.liabilities)}<tr class="grp"><td colspan="3">Owner's equity</td></tr>${row(b.acc(C.capital), s.capital)}${s.drawings ? row(b.acc(C.drawings), -s.drawings) : ''}${row(b.acc(C.profit), s.profitAcc)}${s.otherEq.map((x) => row(x.a, x.v)).join('')}<tr class="click" data-goto="profit"><td></td><td>Current period profit</td><td class="n ${s.current < 0 ? 'neg' : ''}">${U.n(s.current)}</td></tr><tr class="subt"><td></td><td>Total equity</td><td class="n">${U.n(s.te)}</td></tr></tbody><tfoot><tr class="final"><td></td><td>Liabilities + equity</td><td class="n">${U.n(s.tl + s.te)}</td></tr></tfoot></table></section></div>
        <p class="check ${s.diff ? 'bad' : ''}">${ic(s.diff ? 'info' : 'check')}${s.diff ? 'Difference of ' + M(s.diff) : 'Assets = Liabilities + Equity'}</p>`;
    },
    bind(root) {
      const b = bk(), to = () => BS.to || U.today();
      const t = $('#bs-tab', root); UI.seg(t); t.addEventListener('click', (e) => { const x = e.target.closest('[data-t]'); if (x) { BS.tab = x.dataset.t; setTimeout(A.refresh, UI.reduce() ? 0 : 160); } });
      const d = $('#bs-to', root); d.onclick = () => UI.calendar(d, { value: to(), onPick: (v) => { BS.to = v === U.today() ? '' : v; A.refresh(); } });
      $$('[data-led]', root).forEach((x) => (x.onclick = () => V.ledger.openFor(+x.dataset.led)));
      $$('[data-goto]', root).forEach((x) => (x.onclick = () => A.go(x.dataset.goto)));
      $('[data-csv]', root).onclick = () => {
        if (BS.tab === 'tb') { const tb = b.trialBalance(to()); return A.csv(`trial-balance-${to()}.csv`, [['Trial balance as of', to()], ['Code', 'Account', 'Debit', 'Credit'], ...tb.rows.map((x) => [x.a.code, x.a.name, x.dr ? A.rs(x.dr) : '', x.cr ? A.rs(x.cr) : '']), ['', 'Total', A.rs(tb.dr), A.rs(tb.cr)]]); }
        const s = b.balanceSheet(to());
        A.csv(`balance-sheet-${to()}.csv`, [['Balance sheet as of', to()], [], ['Assets'], ...s.assets.map((x) => [x.a.code, x.a.name, A.rs(x.v)]), ['', 'Total assets', A.rs(s.ta)], [], ['Liabilities'], ...s.liabilities.map((x) => [x.a.code, x.a.name, A.rs(x.v)]), ['', 'Total liabilities', A.rs(s.tl)], [], ['Equity'], [C.capital, "Owner's capital", A.rs(s.capital)], [C.drawings, "Owner's drawings", A.rs(-s.drawings)], [C.profit, 'Profit account', A.rs(s.profitAcc)], ['', 'Profit not yet closed', A.rs(s.current)], ['', 'Total equity', A.rs(s.te)], [], ['', 'Liabilities + equity', A.rs(s.tl + s.te)]]);
      };
      $('[data-print]', root).onclick = () => {
        if (BS.tab === 'tb') { const tb = b.trialBalance(to()); return A.print(`Trial balance · ${U.fmtDate(to())}`, `<table><thead><tr><th>Code</th><th>Account</th><th class="n">Debit (Rs)</th><th class="n">Credit (Rs)</th></tr></thead><tbody>${tb.rows.map((x) => `<tr><td>${x.a.code}</td><td>${U.esc(x.a.name)}</td><td class="n">${x.dr ? U.n(x.dr) : ''}</td><td class="n">${x.cr ? U.n(x.cr) : ''}</td></tr>`).join('')}</tbody><tfoot><tr><td></td><td>Total</td><td class="n">${U.n(tb.dr)}</td><td class="n">${U.n(tb.cr)}</td></tr></tfoot></table>`); }
        const s = b.balanceSheet(to()); const r = (l) => l.map((x) => `<tr><td>${U.esc(x.a.name)}</td><td class="n">${U.n(x.v)}</td></tr>`).join('');
        A.print(`Balance sheet · ${U.fmtDate(to())}`, `<table><thead><tr><th>Assets</th><th class="n"></th></tr></thead><tbody>${r(s.assets)}</tbody><tfoot><tr><td>Total assets</td><td class="n">${U.n(s.ta)}</td></tr></tfoot></table><br><table><thead><tr><th>Liabilities & equity</th><th class="n"></th></tr></thead><tbody>${r(s.liabilities)}<tr><td>Owner's capital</td><td class="n">${U.n(s.capital)}</td></tr><tr><td>Less drawings</td><td class="n">${U.n(-s.drawings)}</td></tr><tr><td>Profit account</td><td class="n">${U.n(s.profitAcc)}</td></tr><tr><td>Profit not yet closed</td><td class="n">${U.n(s.current)}</td></tr></tbody><tfoot><tr><td>Liabilities + equity</td><td class="n">${U.n(s.tl + s.te)}</td></tr></tfoot></table>`);
      };
    },
  };
})();
