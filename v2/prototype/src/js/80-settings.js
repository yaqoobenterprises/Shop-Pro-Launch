/* Shop Pro · settings */
(() => {
  const U = SP.util, UI = SP.ui, E = SP.engine, A = SP.app, St = SP.store, { $, $$, ic } = UI;
  const V = A.views, st = () => A.s, bk = () => A.book;
  const SECTIONS = [['profile', 'Profile & business', 'store'], ['books', 'Books & defaults', 'ledger'], ['appearance', 'Appearance', 'sun'], ['data', 'Backup & data', 'archive']];

  const body = {
    profile() {
      const s = st();
      return `<h2 style="font-size:16px;font-weight:650;margin-bottom:12px">Profile &amp; business</h2><button type="button" class="facebtn" data-face-me>${UI.avatar(s.user, 'lg')}<span>Change photo</span></button>
      <form id="sf-profile" class="fgrid" novalidate>
        <label class="f" data-field="uname"><span class="lab">Your name</span><input class="in" id="sp-uname" value="${U.esc(s.user.name)}" maxlength="60" autocomplete="name"></label>
        <label class="f" data-field="email"><span class="lab">Email</span><input class="in" id="sp-email" type="email" value="${U.esc(s.user.email)}" maxlength="120" autocomplete="email"></label>
        <label class="f" data-field="biz"><span class="lab">Business name</span><input class="in" id="sp-biz" value="${U.esc(s.business.name)}" maxlength="80" autocomplete="organization"></label>
        <label class="f"><span class="lab">Business phone <span class="opt">optional</span></span><input class="in" id="sp-phone" type="tel" value="${U.esc(s.business.phone)}" maxlength="30"></label>
        <label class="f full"><span class="lab">Address <span class="opt">optional</span></span><textarea class="in" id="sp-addr" maxlength="200">${U.esc(s.business.address)}</textarea></label>
        <div class="full" style="display:flex;justify-content:flex-end"><button class="btn pri" type="submit">${ic('check')}Save changes</button></div>
      </form>`;
    },
    books() {
      const s = st(), b = bk();
      const pick = (id, label, val, type) => `<div class="f"><span class="lab">${label}</span><button type="button" class="pick" id="${id}" data-type="${type}" data-val="${val}"><span>${U.esc(b.acc(val)?.name || 'Choose')}</span>${ic('chev')}</button></div>`;
      return `<h2 style="font-size:16px;font-weight:650">Books &amp; defaults</h2><div style="height:8px"></div>
      <div class="srows"><div class="srow"><div><b>Currency</b><small>Two decimals</small></div><span class="tag">PKR · Rs</span></div>
      <div class="srow"><div><b>Fiscal year starts</b><small>Used for year totals</small></div><button class="pick" id="sb-fy" style="width:auto"><span>${U.MONTHS[s.business.fyStartMonth - 1]}</span>${ic('chev')}</button></div>
      <div class="srow"><div><b>Books closed through</b><small>${s.business.lockDate ? U.fmtDate(s.business.lockDate) : 'Not closed'}</small></div><a class="btn sm" href="#profit">${ic('lock')}Profit account</a></div></div>
      <h3 style="font-size:13.5px;font-weight:650;margin:18px 0 8px">Quick entry defaults</h3>
      <div class="fgrid">${pick('sb-inc', 'Sale account', s.prefs.defaultIncome, 'income')}${pick('sb-exp', 'Expense account', s.prefs.defaultExpense, 'expense')}</div>`;
    },
    appearance() {
      const t = St.theme.get();
      return `<h2 style="font-size:16px;font-weight:650">Appearance</h2><div style="height:14px"></div>
      <div class="themes">${[['light', 'Light', 'sun', ''], ['dark', 'Dark', 'moon', 'd'], ['system', 'Match device', 'monitor', 's']].map(([k, l, i, c]) => `<button data-theme-pick="${k}" aria-pressed="${t === k}"><span class="pv ${c}"><i></i><span><i></i><i></i></span></span><span style="display:flex;gap:8px;align-items:center">${ic(i)}${l}</span></button>`).join('')}</div>
      <div class="srow" style="margin-top:12px"><div><b>Motion</b><small>Follows device setting</small></div><span class="tag">${UI.reduce() ? 'Reduced' : 'On'}</span></div>
      <div class="srow"><div><b>Keyboard shortcuts</b><small>N · Ctrl K · G then O</small></div><button class="btn sm" data-keys>${ic('keyboard')}View all</button></div>`;
    },
    data() {
      const s = st();
      return `<h2 style="font-size:16px;font-weight:650">Backup &amp; data</h2><div style="height:14px"></div>
      <div class="figs" style="margin-bottom:10px"><div><small>Entries</small><b>${s.entries.length.toLocaleString('en-PK')}</b></div><div><small>People</small><b>${s.people.length}</b></div><div><small>Accounts</small><b>${s.accounts.length}</b></div><div><small>Size</small><b>${Math.ceil(JSON.stringify(s).length / 1024)} KB</b></div></div>
      ${St.saveOk ? '' : `<p class="formerr">The browser is not saving changes. Download a backup now.</p>`}
      <div class="srows"><div class="srow"><div><b>Download backup</b><small>JSON file</small></div><button class="btn pri sm" data-backup>${ic('dl')}Download</button></div>
      <div class="srow"><div><b>Restore from backup</b><small>Replaces current books</small></div><label class="btn sm" style="cursor:pointer">${ic('up')}Choose file<input type="file" id="sd-file" accept=".json,application/json" class="sr"></label></div>
      <div class="srow"><div><b>Export journal</b><small>CSV</small></div><button class="btn sm" data-csv>${ic('dl')}Export CSV</button></div>
      <div class="srow"><div><b>${s.sample ? 'Start my real books' : 'Start over with empty books'}</b><small>Keeps chart of accounts</small></div><button class="btn sm danger" data-empty>Start fresh</button></div>
      <div class="srow"><div><b>Load the sample shop</b><small>Replaces current books</small></div><button class="btn sm" data-sample>Load sample</button></div></div>`;
    },
  };

  V.preferences = { title: 'Settings', html: () => '', bind() {} };
  let open = null;
  A.settings = (sec = 'profile') => {
    if (open && !open.closed && open.el.isConnected) { open.go(sec); return; }
    let k = SECTIONS.some((x) => x[0] === sec) ? sec : 'profile';
    const s = UI.sheet({ title: 'Settings', size: 'xl', body: `<div class="set"><nav class="setnav" aria-label="Settings sections">${SECTIONS.map(([id, l, i]) => `<button data-sec="${id}">${ic(i)}${l}</button>`).join('')}</nav><section id="set-body"></section></div>`, onClose: () => { open = null; off(); } });
    open = s;
    const root = s.el;
    const draw = () => { $$('[data-sec]', root).forEach((b) => b.setAttribute('aria-current', b.dataset.sec === k)); $('#set-body', root).innerHTML = body[k](); bindSec(root, k, draw); };
    s.go = (x) => { k = SECTIONS.some((y) => y[0] === x) ? x : k; draw(); };
    $$('[data-sec]', root).forEach((b) => (b.onclick = () => { k = b.dataset.sec; draw(); }));
    const off = St.on(() => { if (!s.closed) draw(); });
    draw();
  };
  function bindSec(root, k, redraw) {
      const b = bk();
      if (k === 'profile') {
        $('[data-face-me]', root).onclick = () => UI.facePicker({ title: 'Your photo', person: st().user, onPick: (ph) => { A.commit('Photo', (_, s) => (s.user.photo = ph || ''), { toast: ph ? 'Photo saved' : 'Photo removed', undo: false }); A.reshell(); } });
        $('#sf-profile', root).onsubmit = (e) => {
        e.preventDefault(); UI.clearErrs(root);
        const uname = $('#sp-uname').value.trim(), email = $('#sp-email').value.trim(), biz = $('#sp-biz').value.trim();
        if (!uname) return UI.fieldErr(root, 'uname', 'Required');
        if (!/^\S+@\S+\.\S+$/.test(email)) return UI.fieldErr(root, 'email', 'Invalid email');
        if (!biz) return UI.fieldErr(root, 'biz', 'Required');
        A.commit('Profile', (_, s) => { Object.assign(s.user, { name: uname, email }); Object.assign(s.business, { name: biz, phone: $('#sp-phone').value.trim(), address: $('#sp-addr').value.trim() }); }, { toast: 'Saved', undo: false });
        St.session.start(email); A.reshell();
      }; }
      if (k === 'books') {
        const fyb = $('#sb-fy', root);
        fyb.onclick = () => UI.pickList(fyb, { options: U.MONTHS.map((m, i) => ({ value: i + 1, label: m })), value: st().business.fyStartMonth, search: false, onPick: (v) => A.commit('Fiscal year', (_, s) => (s.business.fyStartMonth = +v), { toast: `Fiscal year now starts in ${U.MONTHS[v - 1]}`, undo: false }) });
        $$('[data-type]', root).forEach((p) => (p.onclick = () => UI.pickList(p, { options: b.accountsOf(p.dataset.type).map((a) => ({ value: a.code, label: a.name, sub: String(a.code) })), value: +p.dataset.val, onPick: (v) => A.commit('Default account', (_, s) => (s.prefs[p.dataset.type === 'income' ? 'defaultIncome' : 'defaultExpense'] = +v), { toast: 'Default saved', undo: false }) })));
      }
      if (k === 'appearance') { $$('[data-theme-pick]', root).forEach((x) => (x.onclick = () => { A.setTheme(x.dataset.themePick); redraw(); })); $('[data-keys]', root).onclick = A.shortcuts; }
      if (k === 'data') {
        const backup = () => A.download(`shop-pro-backup-${U.today()}.json`, St.backup());
        $('[data-backup]', root).onclick = backup;
        $('[data-csv]', root).onclick = () => A.csv(`shop-pro-journal-${U.today()}.csv`, [['Entry', 'Date', 'Type', 'Description', 'Account code', 'Account', 'Person', 'Debit', 'Credit'], ...b.sorted().flatMap((e) => { const d = b.describe(e); return e.lines.map((l) => [e.no, e.date, d.label, d.title, l.acc, b.acc(l.acc).name, l.pid ? b.pname(l.pid) : '', l.dr ? A.rs(l.dr) : '', l.cr ? A.rs(l.cr) : '']); })]);
        $('#sd-file', root).onchange = async (e) => {
          const f = e.target.files[0]; e.target.value = ''; if (!f) return;
          try {
            if (f.size > 25 * 1024 * 1024) throw new Error('That file is too large');
            const data = JSON.parse(await f.text()); St.validate(data);
            const ok = await UI.confirm({ title: 'Restore this backup?', text: `${U.esc(data.business.name)} · ${U.plural(data.entries.length, 'entry', 'entries')}, ${U.plural(data.people.length, 'person', 'people')}.<br>Replaces current books.`, ok: 'Restore', danger: true });
            if (!ok) return;
            St.replace(data); St.session.start(data.user.email); UI.toast('Backup restored'); A.reshell();
          } catch (err) { UI.toast(err instanceof SyntaxError ? 'That file is not a Shop Pro backup' : err.message, { error: true }); }
        };
        $('[data-empty]', root).onclick = async () => {
          if (!(await UI.confirm({ title: 'Start with empty books?', text: 'Removes all entries and people.', ok: 'Start fresh', danger: true }))) return;
          const s = st(); St.useEmpty({ name: s.user.name, email: s.user.email, business: s.sample ? s.business.name : s.business.name });
          St.change('Keep chart', (_, ns) => { ns.accounts = s.accounts.map((a) => ({ ...a, archived: a.sys ? undefined : a.archived })); ns.business = { ...s.business, lockDate: '' }; ns.prefs = s.prefs; ns.user.phone = s.user.phone; });
          UI.toast('Empty books are ready'); A.reshell();
        };
        $('[data-sample]', root).onclick = async () => { if (!(await UI.confirm({ title: 'Load the sample shop?', text: 'Replaces current books.', ok: 'Load sample', danger: !st().sample }))) return; St.useSample(); St.session.start(st().user.email); UI.toast('Sample books loaded'); A.reshell(); };
      }
  }
})();
