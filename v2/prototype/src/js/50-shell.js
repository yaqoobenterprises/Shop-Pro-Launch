/* Shop Pro · shell: routing, navigation, theme, sign-in, palette, shortcuts */
SP.app = (() => {
  const U = SP.util, UI = SP.ui, St = SP.store, { $, $$, ic } = UI;
  const views = {};
  const app = {
    views, route: '', params: '',
    period: { from: U.monthStart(U.today()), to: U.today() },
    get book() { return St.book; }, get s() { return St.state; },
  };

  const NAV = [
    ['Daily', [['overview', 'Overview', 'home'], ['entry', 'Quick entry', 'bolt'], ['transactions', 'Transactions', 'list'], ['people', 'People', 'people'], ['items', 'Items', 'box']]],
    ['Books', [['receivables', 'Receivables', 'inbox'], ['payables', 'Payables', 'outbox'], ['journal', 'Journal', 'journal'], ['ledger', 'Ledger', 'ledger'], ['accounts', 'Chart of accounts', 'tree']]],
    ['Results', [['profit', 'Profit account', 'trophy'], ['balance', 'Balance sheet', 'scale']]],
  ];
  const ALL = [...NAV.flatMap(([, l]) => l), ['preferences', 'Settings', 'cog']];
  const PUBLIC = new Set(['signin', 'signup', 'verify', 'setup']);

  // ---------- theme ----------
  const mq = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const t = St.theme.get();
    document.documentElement.dataset.theme = t === 'system' ? (mq.matches ? 'dark' : 'light') : t;
  }
  mq.addEventListener?.('change', applyTheme);
  app.setTheme = (t) => { St.theme.set(t); applyTheme(); app.refresh(); };

  // ---------- shell markup ----------
  function shell() {
    const s = app.s;
    document.body.innerHTML = `<div class="app">
<aside class="side" aria-label="Main">
 <a class="brand" href="#overview"><span><span class="wm">Shop<span>Pro</span><b>.</b></span><small>${U.esc(s.business.name)}</small></span></a>
 <a class="btn pri new" href="#entry" title="New entry · N">${ic('plus')}<span>New entry</span></a>
 <nav class="nav">${NAV.map(([g, l]) => `<div class="navg">${g}</div>${l.map(([k, n, i]) => `<a href="#${k}" data-k="${k}" title="${n}">${ic(i)}<span>${n}</span>${k === 'receivables' ? '<em class="badge" id="nb-rec" hidden></em>' : ''}</a>`).join('')}`).join('')}
  <div class="navg">&nbsp;</div><a href="#preferences" title="Settings">${ic('cog')}<span>Settings</span></a></nav>
 <button class="me" id="me" aria-haspopup="menu">${UI.avatar(s.user, 'sm')}<div><b>${U.esc(s.user.name)}</b><small>${U.esc(s.user.email)}</small></div></button>
</aside>
<header class="top"><a class="brand" href="#overview"><span class="wm">Shop<span>Pro</span><b>.</b></span></a><button class="iconbtn" data-act="palette" aria-label="Search">${ic('search')}</button><button class="iconbtn" id="me2" aria-label="Account menu">${UI.avatar(s.user, 'sm')}</button></header>
<main class="main" id="view" tabindex="-1"></main>
<nav class="tabbar" aria-label="Main">
 <a href="#overview" data-k="overview">${ic('home')}Home</a><a href="#transactions" data-k="transactions">${ic('list')}Entries</a>
 <a href="#entry" class="fab" aria-label="New entry">${ic('plus')}</a>
 <a href="#people" data-k="people">${ic('people')}People</a><button data-act="more" data-k="more">${ic('menu')}More</button>
</nav></div>`;
    const meMenu = (el) => UI.menu(el, [
      { label: 'Profile & business', icon: 'user', run: () => app.settings('profile') },
      { label: 'Settings', icon: 'cog', run: () => app.settings() },
      { label: document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme', icon: document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', run: () => app.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
      { label: 'Search', icon: 'search', run: palette },
      { label: 'Shortcuts', icon: 'keyboard', run: shortcuts },
      '-',
      { label: 'Sign out', icon: 'logout', run: signOut },
    ]);
    $('#me').onclick = (e) => meMenu(e.currentTarget);
    $('#me2').onclick = (e) => meMenu(e.currentTarget);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'palette') palette();
    if (a.dataset.act === 'more') more();
  });
  function more() {
    const s = UI.sheet({ title: 'Menu', body: `<div class="rows">${ALL.filter(([k]) => !['overview', 'transactions', 'people'].includes(k)).map(([k, n, i]) => `<a class="row" href="#${k}" data-close><span class="tico">${ic(i)}</span><span class="main-t"><b>${n}</b></span>${ic('chevR', 'faint')}</a>`).join('')}<button class="row" data-close data-out><span class="tico">${ic('logout')}</span><span class="main-t"><b>Sign out</b></span></button></div>` });
    $('[data-out]', s.el).onclick = signOut;
  }
  function badges() {
    const n = app.book.ageing(1100).filter((x) => x.days > 30).length, b = $('#nb-rec');
    if (b) { b.hidden = !n; b.textContent = n; b.title = `${n} customers owe for over 30 days`; }
  }

  // ---------- routing ----------
  function go(route, params = '') { const h = '#' + route + (params ? '-' + params : ''); if (location.hash === h) render(); else location.hash = h; }
  app.go = go;
  function parse() {
    const h = location.hash.slice(1) || '';
    const m = h.match(/^([a-z]+)(?:-(.+))?$/);
    return m ? [m[1], m[2] || ''] : ['', ''];
  }
  let shellOn = false, lastRoute = '';
  function render() {
    let [r, p] = parse();
    const signedIn = !!St.session.get() && !!app.s;
    if (!signedIn && !PUBLIC.has(r)) { r = 'signin'; history.replaceState(null, '', '#signin'); }
    if (signedIn && PUBLIC.has(r) && r !== 'setup') { r = 'overview'; history.replaceState(null, '', '#overview'); }
    if (!views[r]) { r = signedIn ? 'overview' : 'signin'; history.replaceState(null, '', '#' + r); }
    if (r === 'preferences') { history.replaceState(null, '', lastRoute && !lastRoute.startsWith('#preferences') ? lastRoute : '#overview'); render(); app.settings?.(p); return; }
    const changed = location.hash !== lastRoute;
    app.route = r; app.params = p;
    if (changed) { UI.closePop(); UI.sheets.slice().forEach((s) => s.close()); }
    const v = views[r];
    if (v.public) { lastRoute = location.hash; shellOn = false; document.body.innerHTML = v.html(p); v.bind?.(document.body, p); document.title = (v.title || 'Shop Pro') + ' · Shop Pro'; return; }
    if (!shellOn) { shell(); shellOn = true; }
    const main = $('#view');
    $$('[data-k]').forEach((a) => { const on = a.dataset.k === r || (r === 'person' && a.dataset.k === 'people') || (r === 'item' && a.dataset.k === 'items'); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
    const title = typeof v.title === 'function' ? v.title(p) : v.title;
    document.title = `${title} · Shop Pro`;
    main.innerHTML = v.html(p);
    v.bind?.(main, p);
    if (changed) { scrollTo(0, 0); lastRoute = location.hash; main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); }
    badges();
  }
  app.render = render;
  app.reshell = () => { UI.sheets.slice().forEach((s) => s.close()); shellOn = false; render(); };
  app.refresh = () => { const y = scrollY; render(); scrollTo(0, y); };
  addEventListener('hashchange', render);

  // ---------- mutations with feedback ----------
  /** Run a book change; show success with Undo; re-render. Returns result or throws. */
  app.commit = (label, fn, { toast = label, undo = true, after } = {}) => {
    const out = St.change(label, fn);
    if (!St.saveOk) UI.toast('Saved for this visit only. Browser storage is full or blocked.', { error: true });
    else if (toast) UI.toast(toast, undo ? { action: 'Undo', onAction: () => { const l = St.undo(); if (l) { UI.toast(`Undone: ${l}`); app.refresh(); } } } : {});
    after?.(out);
    app.refresh();
    return out;
  };
  St.on((src) => { if (src === 'external') { UI.toast('Updated from another tab'); app.refresh(); } });

  // ---------- auth (prototype) ----------
  const authPage = (inner) => `<div class="auth"><section class="panel"><div class="brand"><span class="wm">Shop<span>Pro</span><b>.</b></span></div><button class="iconbtn tool" data-theme-toggle aria-label="Switch theme">${ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>${inner}</section></div>`;
  const bindThemeToggle = (root) => { const t = $('[data-theme-toggle]', root); if (t) t.onclick = () => { app.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }; };
  const pending = { email: '', name: '', business: '' };
  const busy = (btn, ms = 650) => new Promise((r) => { btn.classList.add('busy'); setTimeout(() => { btn.classList.remove('busy'); r(); }, UI.reduce() ? 0 : ms); });

  function startApp(msg) {
    St.session.start(app.s.user.email);
    document.body.innerHTML = `<div class="boot"><span class="wm">Shop<span>Pro</span><b>.</b></span><div class="bar"><i></i></div></div>`;
    setTimeout(() => { shellOn = false; location.hash = '#overview'; render(); if (msg) UI.toast(msg); }, UI.reduce() ? 0 : 700);
  }
  function signOut() { St.session.end(); shellOn = false; location.hash = '#signin'; render(); }

  views.signin = {
    public: true, title: 'Sign in',
    html: () => {
      const has = !!app.s;
      return authPage(`<form class="form" id="f-in" novalidate><h2>Sign in</h2>
<label class="f" data-field="email"><span class="lab">Email</span><input class="in" id="in-email" type="email" autocomplete="email" value="${U.esc(has ? app.s.user.email : '')}"></label>
<label class="f" data-field="pass"><span class="lab">Password <button type="button" class="lnk" data-forgot>Forgot?</button></span><input class="in" id="in-pass" type="password" autocomplete="current-password"></label>
<button class="btn pri" type="submit"><span>Sign in</span></button>
<p class="alt"><a href="#signup">Create account</a></p>
<button type="button" class="demo" data-demo><span><b>Open sample shop</b><small>Yaqoob Enterprises · demo data</small></span>${ic('arrowR')}</button>
<p class="proto">Prototype · data stays in this browser</p></form>`);
    },
    bind(root) {
      bindThemeToggle(root);
      $('#f-in', root).onsubmit = async (e) => {
        e.preventDefault(); UI.clearErrs(root);
        const email = $('#in-email').value.trim().toLowerCase(), pass = $('#in-pass').value;
        if (!/^\S+@\S+\.\S+$/.test(email)) return UI.fieldErr(root, 'email', 'Enter a valid email');
        if (!pass) return UI.fieldErr(root, 'pass', 'Enter your password');
        await busy($('button[type=submit]', root));
        if (!app.s || app.s.user.email.toLowerCase() !== email) return UI.fieldErr(root, 'email', app.s ? 'No account with this email' : 'No account with this email');
        startApp();
      };
      $('[data-forgot]', root).onclick = () => UI.toast('Reset link sent');
      $('[data-demo]', root).onclick = async (e) => {
        const btn = e.currentTarget;
        if (app.s && !app.s.sample && app.s.entries.length) { const ok = await UI.confirm({ title: 'Replace your books?', text: `${U.plural(app.s.entries.length, 'entry', 'entries')} will be replaced.`, ok: 'Replace', danger: true }); if (!ok) return; }
        await busy(btn, 400);
        if (!app.s?.sample) St.useSample();
        startApp();
      };
    },
  };

  views.signup = {
    public: true, title: 'Create account',
    html: () => authPage(`<form class="form" id="f-up" novalidate><div class="steps"><i class="on"></i><i></i><i></i></div><h2>Create account</h2>
<label class="f" data-field="name"><span class="lab">Name</span><input class="in" id="up-name" autocomplete="name" value="${U.esc(pending.name)}"></label>
<label class="f" data-field="email"><span class="lab">Email</span><input class="in" id="up-email" type="email" autocomplete="email" value="${U.esc(pending.email)}"></label>
<label class="f" data-field="pass"><span class="lab">Password <span class="opt">8+</span></span><input class="in" id="up-pass" type="password" autocomplete="new-password"></label>
<button class="btn pri" type="submit"><span>Continue</span></button>
<p class="alt"><a href="#signin">Sign in instead</a></p></form>`),
    bind(root) {
      bindThemeToggle(root);
      $('#f-up', root).onsubmit = async (e) => {
        e.preventDefault(); UI.clearErrs(root);
        const name = $('#up-name').value.trim(), email = $('#up-email').value.trim().toLowerCase(), pass = $('#up-pass').value;
        if (!name) return UI.fieldErr(root, 'name', 'Enter your name');
        if (!/^\S+@\S+\.\S+$/.test(email)) return UI.fieldErr(root, 'email', 'Enter a valid email');
        if (pass.length < 8) return UI.fieldErr(root, 'pass', 'Use at least 8 characters');
        Object.assign(pending, { name, email });
        await busy($('button[type=submit]', root));
        location.hash = '#verify';
      };
    },
  };

  views.verify = {
    public: true, title: 'Verify email',
    html: () => authPage(`<form class="form" id="f-v" novalidate><div class="steps"><i class="on"></i><i class="on"></i><i></i></div><h2>Verify email</h2><p>Code sent to <b>${U.esc(pending.email || '')}</b></p>
<div class="f" data-field="code"><div class="otp" id="otp"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code">${'<b></b>'.repeat(6)}</div></div>
<button class="btn pri" type="submit" disabled><span>Verify</span></button>
<p class="alt"><button type="button" data-resend>Resend</button> · <a href="#signup">Change email</a></p>
<p class="proto">Prototype · any 6 digits</p></form>`),
    bind(root) {
      bindThemeToggle(root);
      if (!pending.email) { location.hash = '#signup'; return; }
      const inp = $('#code'), cells = $$('#otp b'), btn = $('button[type=submit]', root);
      const paint = () => { const v = (inp.value = inp.value.replace(/\D/g, '').slice(0, 6)); cells.forEach((c, i) => { c.textContent = v[i] || ''; c.classList.toggle('cur', document.activeElement === inp && i === Math.min(v.length, 5)); }); btn.disabled = v.length < 6; if (v.length === 6) $('#f-v').requestSubmit(); };
      inp.addEventListener('input', paint); inp.addEventListener('focus', paint); inp.addEventListener('blur', paint);
      $('#otp').onclick = () => inp.focus();
      setTimeout(() => inp.focus(), 50);
      $('[data-resend]', root).onclick = () => UI.toast(`New code sent to ${pending.email}`);
      $('#f-v').onsubmit = async (e) => { e.preventDefault(); if (inp.value.length < 6) return; await busy(btn, 700); location.hash = '#setup'; };
    },
  };

  views.setup = {
    public: true, title: 'Set up your shop',
    html: () => authPage(`<form class="form" id="f-s" novalidate><div class="steps"><i class="on"></i><i class="on"></i><i class="on"></i></div><h2>Opening balances</h2>
<label class="f" data-field="biz"><span class="lab">Business name</span><input class="in" id="s-biz" autocomplete="organization"></label>
<div class="fgrid" style="margin-top:14px"><label class="f" data-field="cash"><span class="lab">Cash in hand</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="s-cash" inputmode="decimal" placeholder="0"></span></label>
<label class="f" data-field="bank"><span class="lab">Bank balance</span><span class="money-in"><span class="cur">Rs</span><input class="in" id="s-bank" inputmode="decimal" placeholder="0"></span></label>
<label class="f full" data-field="bankname"><span class="lab">Bank name</span><input class="in" id="s-bankname" placeholder="Bank account"></label></div>
<button class="btn pri" type="submit"><span>Start</span></button></form>`),
    bind(root) {
      bindThemeToggle(root);
      if (!pending.email) { location.hash = '#signup'; return; }
      $('#f-s').onsubmit = async (e) => {
        e.preventDefault(); UI.clearErrs(root);
        const biz = $('#s-biz').value.trim(), cash = $('#s-cash').value.trim(), bank = $('#s-bank').value.trim(), bankName = $('#s-bankname').value.trim();
        if (!biz) return UI.fieldErr(root, 'biz', 'Enter your shop name');
        const c = cash ? U.toPaisa(cash) : 0, b = bank ? U.toPaisa(bank) : 0;
        if (Number.isNaN(c) || c < 0) return UI.fieldErr(root, 'cash', 'Enter an amount like 15000');
        if (Number.isNaN(b) || b < 0) return UI.fieldErr(root, 'bank', 'Enter an amount like 50000');
        if (app.s && app.s.entries.length && !app.s.sample) { const ok = await UI.confirm({ title: 'Replace your books?', text: `${U.plural(app.s.entries.length, 'entry', 'entries')} will be replaced.`, ok: 'Replace', danger: true }); if (!ok) return; }
        await busy($('button[type=submit]', root));
        St.useEmpty({ name: pending.name, email: pending.email, business: biz });
        St.change('Opening balances', (bk, s) => {
          if (bankName) s.accounts.find((a) => a.code === 1010).name = bankName;
          if (c) bk.add({ kind: 'opening', date: U.today(), memo: 'Opening cash', input: { account: 1000, amount: c } });
          if (b) bk.add({ kind: 'opening', date: U.today(), memo: 'Opening bank balance', input: { account: 1010, amount: b } });
        });
        startApp();
      };
    },
  };

  // ---------- palette ----------
  function palette() {
    if ($('.cmdk')) return;
    const bk = app.book;
    const actions = [
      ['New sale', 'bolt', () => go('entry', 'sale')], ['New expense', 'bolt', () => go('entry', 'expense')], ['Payment received', 'handIn', () => go('entry', 'receive')], ['Payment made', 'handOut', () => go('entry', 'pay')],
      ['New journal entry', 'journal', () => views.journal.open()], ['Add person', 'people', () => views.people.add()], ['Add account', 'tree', () => views.accounts.edit()],
      [document.documentElement.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', 'moon', () => app.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')],
    ];
    const all = [
      ...ALL.map(([k, n, i]) => ({ g: 'Go to', label: n, icon: i, run: () => go(k) })),
      ...actions.map(([n, i, run]) => ({ g: 'Actions', label: n, icon: i, run })),
      ...app.s.people.filter((p) => !p.archived).map((p) => ({ g: 'People', label: p.name, sub: p.kind, av: p, run: () => go('person', p.id) })),
      ...app.s.accounts.filter((a) => !a.archived).map((a) => ({ g: 'Accounts', label: a.name, sub: String(a.code), icon: 'ledger', run: () => views.ledger.openFor(a.code) })),
    ];
    const s = UI.sheet({ cls: 'cmdk', body: `<label class="search">${ic('search')}<input placeholder="Search" aria-label="Search"><span class="kbd">Esc</span></label><ul role="listbox"></ul>` });
    s.el.querySelector('.sb').style.padding = '0';
    const inp = $('input', s.el), ul = $('ul', s.el); let hot = 0, items = [];
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      items = all.filter((x) => !q || (x.label + ' ' + (x.sub || '')).toLowerCase().includes(q));
      if (!q) items = items.filter((x) => x.g === 'Go to' || x.g === 'Actions');
      items = items.slice(0, 40); hot = Math.min(hot, Math.max(0, items.length - 1));
      let g = '';
      ul.innerHTML = items.length ? items.map((x, i) => `${x.g !== g ? `<div class="grp">${(g = x.g)}</div>` : ''}<li data-i="${i}" class="${i === hot ? 'hot' : ''}">${x.av ? UI.avatar(x.av, 'sm') : `<span class="tico" style="width:28px;height:28px">${ic(x.icon)}</span>`}<span>${U.esc(x.label)}</span>${x.sub ? `<small>${U.esc(x.sub)}</small>` : ''}</li>`).join('') : `<div class="empty" style="padding:24px">No results</div>`;
      $('li.hot', ul)?.scrollIntoView({ block: 'nearest' });
    };
    const run = (i) => { const x = items[i]; if (!x) return; s.close(); setTimeout(x.run, 10); };
    inp.addEventListener('input', () => { hot = 0; draw(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); hot = Math.min(items.length - 1, hot + 1); draw(); } if (e.key === 'ArrowUp') { e.preventDefault(); hot = Math.max(0, hot - 1); draw(); } if (e.key === 'Enter') { e.preventDefault(); run(hot); } });
    ul.onclick = (e) => { const li = e.target.closest('li'); if (li) run(+li.dataset.i); };
    draw(); setTimeout(() => inp.focus(), 30);
  }
  app.palette = palette;
  function shortcuts() {
    const k = [['N', 'New entry'], ['Ctrl K', 'Search everything'], ['/', 'Search on this page'], ['Enter', 'Post entry'], ['Esc', 'Close'], ['G then O', 'Overview'], ['G then T', 'Transactions'], ['G then P', 'People'], ['G then L', 'Ledger']];
    UI.sheet({ title: 'Keyboard shortcuts', body: `<div class="rows">${k.map(([a, b]) => `<div class="row" style="min-height:44px"><span class="main-t">${b}</span><span>${a.split(' ').map((x) => `<span class="kbd">${x}</span>`).join(' ')}</span></div>`).join('')}</div>` });
  }
  app.shortcuts = shortcuts;

  let gPending = 0;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (UI.popOpen) { UI.closePop(); return; } UI.topSheet()?.close(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { if (app.s && St.session.get()) { e.preventDefault(); palette(); } return; }
    const typing = e.target.closest?.('input,textarea,select,[contenteditable]');
    if (typing || e.ctrlKey || e.metaKey || e.altKey || !shellOn || UI.sheets.length) return;
    const k = e.key.toLowerCase();
    if (gPending && Date.now() - gPending < 900) { const m = { o: 'overview', t: 'transactions', p: 'people', l: 'ledger', j: 'journal', r: 'receivables', a: 'accounts', b: 'balance' }[k]; gPending = 0; if (m) { e.preventDefault(); go(m); } return; }
    if (k === 'g') { gPending = Date.now(); return; }
    if (k === 'n') { e.preventDefault(); go('entry'); }
    if (k === '/') { const f = $('#view [data-search]'); if (f) { e.preventDefault(); f.focus(); } else { e.preventDefault(); palette(); } }
    if (k === '?') shortcuts();
  });
  // focus trap inside sheets
  addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !UI.sheets.length) return;
    const el = UI.topSheet().el, f = $$('button:not([disabled]),a[href],input:not([type=hidden]),textarea,[tabindex]:not([tabindex="-1"])', el).filter((x) => x.getClientRects().length);
    if (!f.length) return; const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } else if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  });

  // ---------- shared view helpers ----------
  app.head = (title, sub = '', acts = '', crumb = '') => `<header class="ph"><div>${crumb}<h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</header>`;
  app.periodBtn = (id = 'period') => `<button class="pick" id="${id}" style="width:auto;min-height:36px;background:var(--s1);box-shadow:var(--shadow)" aria-haspopup="dialog">${ic('cal')}<span>${UI.periodLabel(app.period, app.s.business.fyStartMonth)}</span>${ic('chev')}</button>`;
  app.bindPeriod = (root, id = 'period') => { const b = $('#' + id, root); if (b) b.onclick = () => UI.periodPicker(b, { value: app.period, fy: app.s.business.fyStartMonth, onPick: (r) => { app.period = r; app.refresh(); } }); };
  app.download = async (filename, data, btn) => {
    try {
      const d = await window.claude?.use?.('downloads');
      if (d) { await d.save({ filename, data }); UI.toast('Saved ' + filename); return; }
    } catch (e) { if (e?.code === 'declined') return; }
    try {
      const url = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.csv') ? 'text/csv' : filename.endsWith('.html') ? 'text/html' : 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000);
      UI.toast('Downloaded ' + filename);
    } catch { try { await navigator.clipboard.writeText(data); UI.toast('Copied to clipboard instead'); } catch { UI.toast("Couldn't save the file here", { error: true }); } }
  };
  const csvCell = (v) => (typeof v === 'number' ? String(v) : '"' + String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"');
  app.csv = (name, rows) => app.download(name, '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  app.rs = (p) => +(p / 100).toFixed(2);
  /** Printable statement: print where allowed, else download as HTML to print. */
  app.print = (title, inner) => {
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${U.esc(title)}</title><style>body{font:13px/1.5 system-ui,sans-serif;color:#111;margin:32px}h1{font-size:20px;margin:0}p{color:#555;margin:2px 0 18px}table{width:100%;border-collapse:collapse}th,td{padding:7px 8px;text-align:left}th{font-size:11px;color:#555;background:#f1f3ef}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}tr:nth-child(even) td{background:#fafbf9}tfoot td{font-weight:700}small{color:#777;display:block}</style></head><body><h1>${U.esc(app.s.business.name)}</h1><p>${U.esc(title)} · printed ${U.fmtDate(U.today())}</p>${inner}</body></html>`;
    if (!window.claude) { const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); return; } }
    app.download(title.replace(/[^\w]+/g, '-').toLowerCase() + '.html', html);
  };

  app.boot = () => {
    applyTheme();
    St.load();
    render();
  };
  return app;
})();
