/* Shop Pro · utilities
   Money is integer paisa everywhere (1 rupee = 100 paisa). Dates are 'YYYY-MM-DD' strings in shop time. */
const SP = (globalThis.SP = globalThis.SP || {});

SP.util = (() => {
  const TZ = 'Asia/Karachi';
  const MAX_PAISA = 99999999999; // Rs 999,999,999.99

  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = () => dayFmt.format(new Date());
  const parse = (d) => new Date(d + 'T12:00:00Z');
  const iso = (dt) => dt.toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = parse(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
  const addMonths = (d, n) => { const x = parse(d.slice(0, 8) + '01'); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); };
  const monthStart = (d) => d.slice(0, 8) + '01';
  const monthEnd = (d) => addDays(addMonths(d, 1), -1);
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const validDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(parse(d)) && iso(parse(d)) === d;
  const weekday = (d) => (parse(d).getUTCDay() + 6) % 7; // Mon = 0

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = MONTHS.map((m) => m.slice(0, 3));
  const fmtDate = (d, o = {}) => {
    if (!d) return '';
    const [y, m, x] = d.split('-').map(Number);
    if (o.short) return `${x} ${MON[m - 1]}`;
    return `${x} ${MON[m - 1]} ${y}`;
  };
  const relDate = (d, ref = today()) => {
    const n = daysBetween(d, ref);
    if (n === 0) return 'Today';
    if (n === 1) return 'Yesterday';
    if (n > 1 && n < 7) return parse(d).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    return d.slice(0, 4) === ref.slice(0, 4) ? fmtDate(d, { short: true }) : fmtDate(d);
  };

  // Fiscal year (Pakistan default starts in July)
  const fyStart = (d, startMonth = 7) => {
    const [y, m] = d.split('-').map(Number);
    const sy = m >= startMonth ? y : y - 1;
    return `${sy}-${String(startMonth).padStart(2, '0')}-01`;
  };
  const fyLabel = (d, startMonth = 7) => {
    const s = fyStart(d, startMonth); const y = +s.slice(0, 4);
    return startMonth === 1 ? String(y) : `FY ${y}–${String(y + 1).slice(2)}`;
  };

  // Money
  const toPaisa = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : NaN;
    const s = String(v ?? '').replace(/[,\s]/g, '').replace(/^Rs\.?/i, '');
    if (!s) return NaN;
    // simple calculator: digits with + - * /
    if (/^[\d.]+([+\-*/][\d.]+)+$/.test(s)) {
      const n = evalExpr(s); return Number.isFinite(n) ? Math.round(n * 100) : NaN;
    }
    if (!/^\d*\.?\d{0,2}$/.test(s)) return NaN;
    return Math.round(parseFloat(s) * 100);
  };
  function evalExpr(s) {
    const tok = s.match(/[\d.]+|[+\-*/]/g); let pos = 0;
    const num = () => parseFloat(tok[pos++]);
    const term = () => { let v = num(); while (tok[pos] === '*' || tok[pos] === '/') { const op = tok[pos++]; const r = num(); v = op === '*' ? v * r : v / r; } return v; };
    let v = term(); while (tok[pos] === '+' || tok[pos] === '-') { const op = tok[pos++]; const r = term(); v = op === '+' ? v + r : v - r; }
    return pos === tok.length ? v : NaN;
  }
  const isExpr = (v) => /[+\-*/]/.test(String(v).replace(/^-/, ''));
  const validPaisa = (p) => Number.isSafeInteger(p) && p > 0 && p <= MAX_PAISA;
  const num = (p, dec = 'auto') => {
    const r = Math.abs(p) / 100;
    const f = dec === 'auto' ? (p % 100 ? 2 : 0) : dec;
    return r.toLocaleString('en-PK', { minimumFractionDigits: f, maximumFractionDigits: f });
  };
  const money = (p, o = {}) => {
    if (p == null || Number.isNaN(p)) return '—';
    const sign = p < 0 ? '−' : o.plus && p > 0 ? '+' : '';
    return `${sign}Rs\u00A0${num(p, o.dec ?? 'auto')}`;
  };
  /** Plain number for tables (currency in the header). */
  const n = (p) => (p < 0 ? '−' : '') + num(p);
  const sn = (p) => (p > 0 ? '+' : p < 0 ? '−' : '') + num(p);
  const compact = (p) => {
    const r = Math.abs(p) / 100, s = p < 0 ? '−' : '';
    const f = (v, u) => s + (v >= 100 ? Math.round(v) : +v.toFixed(1)) + u;
    if (r >= 1e9) return f(r / 1e9, 'B');
    if (r >= 1e6) return f(r / 1e6, 'M');
    if (r >= 1e3) return f(r / 1e3, 'k');
    return s + Math.round(r);
  };
  /** The comparable earlier period: same days of last month for month-to-date, else the same length just before. */
  const prevPeriod = (r) => {
    if (r.from.slice(8) === '01' && r.from.slice(0, 7) === r.to.slice(0, 7)) {
      const pm = addMonths(r.from, -1), end = monthEnd(pm), d = pm.slice(0, 8) + r.to.slice(8);
      return { from: pm, to: d > end ? end : d };
    }
    const n = daysBetween(r.from, r.to) + 1;
    return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const uid = (p = '') => p + (globalThis.crypto?.randomUUID ? crypto.randomUUID().slice(0, 13) : Math.random().toString(36).slice(2, 15));
  const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
  const initials = (name) => {
    const w = String(name || '?').trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
    return ((w[0]?.[0] || '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
  };
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-PK')} ${n === 1 ? one : many}`;
  const by = (f) => (a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; };

  const qty = (q) => (Math.round(q * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
  return { qty, TZ, MAX_PAISA, today, parse, iso, addDays, addMonths, monthStart, monthEnd, daysBetween, validDate, weekday, MONTHS, MON, fmtDate, relDate, fyStart, fyLabel, toPaisa, isExpr, prevPeriod, validPaisa, num, money, n, sn, compact, esc, uid, clone, initials, hash, rng, plural, by };
})();
