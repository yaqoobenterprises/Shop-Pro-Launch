// Shop Pro landing page behaviour, loaded by welcome.html (no inline scripts, for the CSP).
{
const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const icon = (name, cls = '') => { const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', ('ico ' + cls).trim()); svg.setAttribute('aria-hidden', 'true'); const use = document.createElementNS(NS, 'use'); use.setAttribute('href', '#i-' + name); svg.append(use); return svg; };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = paisa => (paisa / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 });

/* Scroll reveals, once each */
const ro = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); ro.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('.reveal').forEach(el => ro.observe(el));

/* Nav: current section and mobile sheet */
const links = [...document.querySelectorAll('.nav-links a')];
const so = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.setAttribute('aria-current', a.hash === '#' + e.target.id ? 'true' : 'false')); }), { rootMargin: '-45% 0px -50% 0px' });
['features', 'screens', 'how', 'faq'].forEach(id => so.observe($(id)));
const menu = document.querySelector('.menu-btn'), sheet = $('sheet');
const setMenu = open => {
  menu.setAttribute('aria-expanded', open); menu.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  sheet.classList.toggle('open', open); sheet.setAttribute('aria-hidden', !open);
  [...sheet.children].forEach((a, i) => { a.style.transitionDelay = open ? Math.min(i * 60, 400) + 'ms' : '0ms'; a.tabIndex = open ? 0 : -1; });
};
setMenu(false);
menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
sheet.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

/* Tagline: each word lights up as it crosses the trigger line */
const tag = $('tagline');
const words = [];
[...tag.childNodes].forEach(node => {
  if (node.nodeType !== 3) return;
  const frag = document.createDocumentFragment();
  node.textContent.split(/(\s+)/).forEach(part => {
    if (!part) return;
    if (/^\s+$/.test(part)) { frag.append(part); return; }
    const s = document.createElement('span'); s.className = 'w'; s.textContent = part; frag.append(s); words.push(s);
  });
  node.replaceWith(frag);
});
if (reduce) words.forEach(w => w.classList.add('on'));
else {
  let ticking = false;
  const paint = () => { ticking = false; const line = innerHeight * 0.62; words.forEach(w => w.classList.toggle('on', w.getBoundingClientRect().top < line)); };
  const tick = () => { if (!ticking) { ticking = true; requestAnimationFrame(paint); } };
  new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? addEventListener('scroll', tick, { passive: true }) : removeEventListener('scroll', tick))).observe(tag);
  paint();
}

/* Quick entry demo */
const amount = $('amount');
let account = 'Cash in hand', online = true, posting = false, nextNo = 33, entries = [], lastId = null, toastTimer;
const parse = text => {
  const t = text.replace(/,/g, '').replace(/\s/g, '');
  if (!t) return { error: 'Enter an amount' };
  if (!/^\d+(\.\d{1,2})?(\+\d+(\.\d{1,2})?)*$/.test(t)) return { error: 'Use numbers and + only, like 1200+350' };
  const paisa = t.split('+').reduce((s, p) => { const [r, f = ''] = p.split('.'); return s + Number(r) * 100 + Number((f + '00').slice(0, 2)); }, 0);
  if (!paisa) return { error: 'Enter an amount above zero' };
  if (paisa > 99999999999) return { error: 'That amount is too large' };
  return { paisa };
};
const preview = () => {
  const r = parse(amount.value);
  $('calc').textContent = r.paisa ? '= ' + fmt(r.paisa) : '';
  $('dr').textContent = r.paisa ? fmt(r.paisa) : '—'; $('cr').textContent = r.paisa ? fmt(r.paisa) : '—';
  $('dr-acc').textContent = account;
  return r;
};
amount.addEventListener('input', () => { $('amount-err').textContent = ''; preview(); });
document.querySelectorAll('[data-pay]').forEach(b => b.addEventListener('click', () => {
  account = b.dataset.pay; document.querySelectorAll('[data-pay]').forEach(x => x.setAttribute('aria-pressed', x === b)); preview();
}));
const status = () => {
  const pending = entries.filter(e => !e.no).length;
  $('status').classList.toggle('off', !online);
  $('status-text').textContent = online ? (pending ? 'Syncing…' : 'Synced') : 'Offline · ' + pending + ' pending';
};
const render = () => {
  const ul = $('today');
  ul.replaceChildren();
  if (!entries.length) { const li = document.createElement('li'); li.className = 'empty caption-2'; li.textContent = 'Your first entry shows up here'; ul.append(li); }
  entries.forEach(e => {
    const li = document.createElement('li'); li.className = 'entry' + (e.fresh ? ' fresh' : '');
    const left = document.createElement('span'); left.className = 'meta';
    const no = document.createElement('span'); no.className = 'caption-5 faint num'; no.textContent = e.no ? '#' + e.no : '';
    const ttl = document.createElement('span'); ttl.className = 'title-4'; ttl.textContent = 'Sale · ' + e.account;
    left.append(no, ttl);
    const right = document.createElement('span'); right.className = 'meta body-6 num';
    if (!e.no) { const c = icon('clock', 'pending'); c.removeAttribute('aria-hidden'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Waiting to sync'); right.append(c); }
    right.append('+' + fmt(e.paisa)); li.append(left, right); ul.append(li);
  });
  $('today-total').textContent = 'Rs ' + fmt(entries.reduce((s, e) => s + e.paisa, 0));
  status();
};
const sync = () => {
  if (!online) return;
  const pending = entries.filter(e => !e.no);
  if (!pending.length) return status();
  status();
  setTimeout(() => { if (!online) return; pending.forEach(e => { if (entries.includes(e)) e.no = nextNo++; }); render(); }, 900);
};
const showToast = text => {
  $('toast-text').textContent = text; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
};
const post = () => {
  if (posting) return;
  const r = preview();
  if (r.error) { $('amount-err').textContent = r.error; amount.focus(); return; }
  posting = true; const btn = $('post'); btn.disabled = true; btn.replaceChildren(Object.assign(document.createElement('span'), { className: 'spin' }), 'Posting');
  setTimeout(() => {
    const e = { id: crypto.randomUUID(), paisa: r.paisa, account, no: null, fresh: true };
    entries.unshift(e); lastId = e.id; render(); sync();
    setTimeout(() => { e.fresh = false; render(); }, 1000);
    showToast('Sale · Rs ' + fmt(r.paisa));
    amount.value = ''; preview(); amount.focus();
    posting = false; btn.disabled = false; btn.textContent = 'Post entry';
  }, reduce ? 0 : 450);
};
$('post').addEventListener('click', post);
amount.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); post(); } });
$('undo').addEventListener('click', () => {
  entries = entries.filter(e => e.id !== lastId); render(); $('toast').classList.remove('show');
  setTimeout(() => showToast('Undone'), 200);
});
$('net').addEventListener('click', () => {
  online = !online; const b = $('net'); b.setAttribute('aria-pressed', !online);
  b.querySelector('.ico use').setAttribute('href', online ? '#i-wifi-off' : '#i-wifi');
  b.querySelector('span').textContent = online ? 'Go offline' : 'Back online';
  render(); sync();
});
preview(); render();

/* Screens tabs */
const shots = [
  ['quick-entry', "Quick entry screen with a Rs 1,550 cash sale and its journal line, next to today's entries", "Quick entry: the sale, its journal line and today's total in one view."],
  ['receivables', 'Receivables screen showing what each customer owes, split by how many days overdue', 'Receivables: who owes you, and for how long.'],
  ['balance-sheet', 'Balance sheet with assets on one side and liabilities and equity on the other, both totalling Rs 152,895', 'Balance sheet: both sides always match.']
];
const tabs = [...document.querySelectorAll('[role=tab]')];
const pick = i => {
  tabs.forEach((t, j) => { t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1; });
  const img = $('shot-img'); img.style.opacity = 0;
  setTimeout(() => { img.src = 'img/' + shots[i][0] + '.webp'; $('shot-dark').srcset = 'img/' + shots[i][0] + '-dark.webp'; img.alt = shots[i][1]; $('shot-cap').textContent = shots[i][2]; $('shot-panel').setAttribute('aria-labelledby', 'tab-' + i); img.onload = () => { img.style.opacity = 1; }; }, reduce ? 0 : 200);
};
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(i));
  t.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = (i + d + tabs.length) % tabs.length; tabs[n].focus(); pick(n); } });
});

/* FAQ */
const faqs = [
  ['Do I need to know accounting?', "No. You choose Sale, Expense, Payment in or Payment out, and Shop Pro writes the debit and credit for you. The journal is there if you or your accountant want to look."],
  ['What happens when the internet goes?', 'Keep recording. Entries are saved on your device with a small clock next to them, and they send themselves when the connection returns.'],
  ['Can I use it on my phone and my laptop?', 'Yes. It runs in the browser on both, and your books stay the same on every device you sign in on.'],
  ['How do I keep home money apart from the shop?', "Use Drawings for anything you take out for home. It reduces your capital, not your profit, so the profit account shows what the shop really earned."],
  ['Can I track customers who buy on credit?', "Yes. Pick Credit when you record a sale and choose the customer. Their balance, age of the debt and a printable statement are on their page."],
  ['Is my data safe?', 'Every business can read only its own books. Sign in can be protected with an authenticator app, and an encrypted backup is taken every day.'],
  ['Can I move my old notebook or app records?', 'Start from today with opening balances: cash, bank, what customers owe you and what you owe suppliers. Your old records stay as your history.'],
  ['What does it cost?', 'Shop Pro is free to use today. If paid plans ever come, you will hear from us well before, and you can always export your books.']
];
$('faq-list').replaceChildren(...faqs.map(([q, a]) => {
  const d = document.createElement('details'); d.className = 'card reveal in';
  const s = document.createElement('summary'); s.className = 'title-2';
  s.append(q, icon('plus'));
  const p = document.createElement('p'); p.className = 'body-3 muted'; p.textContent = a;
  d.append(s, p); return d;
}));

}
