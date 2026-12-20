/* Shop Pro · UI kit: icons, toasts, sheets, pickers, calendar, chart */
SP.ui = (() => {
  const U = SP.util;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => matchMedia('(max-width: 720px)').matches;

  const P = {
    home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-5v6h-4A1.5 1.5 0 0 1 4 19z"/>',
    bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.75" cy="6.5" r=".9"/><circle cx="4.75" cy="12" r=".9"/><circle cx="4.75" cy="17.5" r=".9"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.9-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16 14.2c2.6-.3 4.6 1.2 5.2 4.3"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    inbox: '<path d="M4 13.5 6.5 5h11l2.5 8.5V19H4z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/>',
    outbox: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M4 14v5h16v-5"/>',
    journal: '<path d="M6.5 3.5H17a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6.5z"/><path d="M6.5 3.5v17M10.5 8.5h5M10.5 12.5h5"/>',
    ledger: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 9h16M9.5 9v11.5"/>',
    tree: '<rect x="3.5" y="4" width="6" height="5" rx="1.2"/><rect x="14.5" y="10" width="6" height="5" rx="1.2"/><rect x="14.5" y="17" width="6" height="4" rx="1.2"/><path d="M6.5 9v10h8M6.5 12.5h8"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 3.5M16 6h3a3 3 0 0 1-3 3.5M12 13v4M8.5 20.5h7M9.5 17h5"/>',
    scale: '<path d="M12 4v16M6 20h12M5 7h14"/><path d="M5 7l-2.5 6a3 3 0 0 0 5 0zM19 7l-2.5 6a3 3 0 0 0 5 0z"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.1a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chev: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
    chevR: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
    chevL: '<path d="M14.5 6.5 9 12l5.5 5.5"/>',
    arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    arrowIn: '<path d="M17 7 7 17M7 9v8h8"/>',
    arrowOut: '<path d="M7 17 17 7M9 7h8v8"/>',
    handIn: '<path d="M4 14h3l4 3h5a2 2 0 0 0 0-4h-3"/><path d="M7 14V20M14 4v6M11 7l3 3 3-3"/>',
    handOut: '<path d="M4 14h3l4 3h5a2 2 0 0 0 0-4h-3"/><path d="M7 14V20M14 10V4M11 7l3-3 3 3"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    plusCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/>',
    minusCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>',
    bank: '<path d="M3.5 9.5 12 4.5l8.5 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3.5 20h17"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
    dots: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6 7l1 12.5h10L18 7M9 7V4.5h6V7"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    dl: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
    up: '<path d="M12 19V8M7.5 12.5 12 8l4.5 4.5M5 4.5h14"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2"/><rect x="7" y="14" width="10" height="6.5" rx="1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    monitor: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
    bars: '<path d="M6 19v-8M12 19V5M18 19v-6"/>',
    line: '<path d="M4 17l5-6 4 3 7-8"/>',
    wallet: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M3.5 10h17M15 14.5h2.5"/>',
    cash: '<rect x="2.5" y="6.5" width="19" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
    phone: '<path d="M5 4h3l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5v3A2 2 0 0 1 16 19 13 13 0 0 1 5 6a2 2 0 0 1 0-2z"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.2"/>',
    undo: '<path d="M9 7 4.5 11.5 9 16M4.5 11.5H15a4.5 4.5 0 0 1 0 9h-3"/>',
    logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
    user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6"/>',
    store: '<path d="M4 9.5V20h16V9.5M3 9.5 5 4h14l2 5.5c0 1.5-1.3 2.5-2.75 2.5S15.5 11 15.5 9.5c0 1.5-1.5 2.5-3 2.5s-3-1-3-2.5c0 1.5-1.3 2.5-2.75 2.5S3 11 3 9.5z"/><path d="M9.5 20v-5h5v5"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    msg: '<path d="M20 11.5a8 8 0 0 1-11.7 7L4 20l1.5-4.2A8 8 0 1 1 20 11.5z"/>',
    archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v10.5h14V9M10 13h4"/>',
    sparkle: '<path d="M12 3.5 13.8 10 20.5 12l-6.7 2-1.8 6.5-1.8-6.5L3.5 12l6.7-2z"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7.5 14h9"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    logo: '<path d="M6 8.5h12l-1 10.5a1.5 1.5 0 0 1-1.5 1.4h-7A1.5 1.5 0 0 1 7 19z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/><path d="M10 14.2l1.6 1.6L14.5 13"/>',
  };
  const ic = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.info}</svg>`;

  const tone = (key) => U.hash(key) % 360;
  /** Avatar: the uploaded photo, else neutral initials. */
  const face = () => 0;
  const avatar = (p, size = '') => p?.photo ? `<span class="av ${size}" style="background-image:url('${U.esc(p.photo)}')" aria-hidden="true"></span>` : `<span class="av ini ${size}" aria-hidden="true">${U.esc(U.initials(p?.name || '?'))}</span>`;
  /** Photo picker: upload (resized to 160px JPEG) or remove. onPick(dataUrl|null). */
  function facePicker({ title = 'Photo', person, onPick }) {
    const s = sheet({ title, size: 'mid', body: `<div class="photo-pick">${avatar(person, 'xl')}<div><label class="btn pri" style="cursor:pointer">${ic('up')}Upload photo<input type="file" accept="image/*" class="sr" id="ph-file"></label>${person?.photo ? `<button class="btn ghost" data-rm>${ic('trash')}Remove</button>` : ''}<p class="hint" style="margin-top:8px">JPG or PNG. Shown as a circle.</p></div></div>` });
    $('#ph-file', s.el).onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (!/^image\//.test(f.type)) return s.err('Choose an image file');
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => { const c = document.createElement('canvas'), z = 160, m = Math.min(img.width, img.height); c.width = c.height = z; c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, z, z); URL.revokeObjectURL(url); s.close(); onPick(c.toDataURL('image/jpeg', 0.82)); };
      img.onerror = () => s.err('That image could not be read');
      img.src = url;
    };
    const rm = $('[data-rm]', s.el); if (rm) rm.onclick = () => { s.close(); onPick(null); };
  }
  /** Donut of positive values. items: [{label, v, color}] */
  function donut(box, items, { total, label = 'Total' } = {}) {
    const R = 52, Cc = 2 * Math.PI * R, pos = items.filter((x) => x.v > 0), sum = pos.reduce((s, x) => s + x.v, 0) || 1;
    const gap = pos.length > 1 ? 3 : 0; let at = 0;
    const arcs = pos.map((x, i) => { const len = (x.v / sum) * Cc, d = Math.max(0.5, len - gap); const a = `<circle class="arc" data-i="${items.indexOf(x)}" cx="60" cy="60" r="${R}" stroke="${x.color}" stroke-dasharray="${d} ${Cc}" transform="rotate(${-90 + (at / Cc) * 360} 60 60)" style="animation-delay:${i * 70}ms"/>`; at += len; return a; }).join('');
    if (!pos.length) { box.innerHTML = `<div class="empty"><b>No balance yet</b></div>`; return; }
    box.innerHTML = `<div class="donut"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${R}" class="trk"/>${arcs}</svg><div class="dc"><span>${U.esc(label)}</span><b>${U.money(total ?? sum)}</b></div></div><ul class="dl">${items.map((x, i) => `<li data-i="${i}" ${x.onClick ? 'tabindex="0" role="button"' : ''}><i style="background:${x.color}"></i><span>${U.esc(x.label)}</span><b class="${x.v < 0 ? 'out-c' : ''}">${U.money(x.v)}</b><em>${x.v > 0 ? Math.round((x.v / sum) * 100) + '%' : ''}</em></li>`).join('')}</ul>`;
    const dc = $('.dc', box);
    const on = (i) => { $$('.arc', box).forEach((a) => a.classList.toggle('dim', i != null && +a.dataset.i !== i)); $$('.dl li', box).forEach((l) => l.classList.toggle('on', +l.dataset.i === i)); dc.innerHTML = i == null ? `<span>${U.esc(label)}</span><b>${U.money(total ?? sum)}</b>` : `<span>${U.esc(items[i].label)}</span><b>${U.money(items[i].v)}</b>`; };
    box.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-i]'); on(t ? +t.dataset.i : null); });
    box.addEventListener('pointerleave', () => on(null));
    box.addEventListener('click', (e) => { const t = e.target.closest('li[data-i]'); if (t) items[+t.dataset.i].onClick?.(); });
    box.addEventListener('keydown', (e) => { const t = e.target.closest('li[data-i]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); items[+t.dataset.i].onClick?.(); } });
  }

  const art = {
    entries: '<svg class="art" viewBox="0 0 96 72" fill="none"><rect x="18" y="10" width="54" height="56" rx="10" fill="var(--s2)"/><rect x="27" y="22" width="26" height="5" rx="2.5" fill="var(--s3)"/><rect x="27" y="33" width="36" height="5" rx="2.5" fill="var(--s3)"/><rect x="27" y="44" width="20" height="5" rx="2.5" fill="var(--s3)"/><circle cx="72" cy="54" r="13" fill="var(--acc)"/><path d="M72 48v12M66 54h12" stroke="var(--acc-ink)" stroke-width="2.4" stroke-linecap="round"/></svg>',
    people: '<svg class="art" viewBox="0 0 96 72" fill="none"><circle cx="38" cy="30" r="14" fill="var(--s3)"/><rect x="18" y="48" width="40" height="16" rx="8" fill="var(--s2)"/><circle cx="64" cy="34" r="11" fill="var(--acc-soft)"/><rect x="50" y="49" width="30" height="13" rx="6.5" fill="var(--acc-soft)"/></svg>',
    done: '<svg class="art" viewBox="0 0 96 72" fill="none"><circle cx="48" cy="36" r="26" fill="var(--acc-soft)"/><path d="M36 37l8 8 16-17" stroke="var(--acc)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    search: '<svg class="art" viewBox="0 0 96 72" fill="none"><circle cx="42" cy="32" r="18" fill="var(--s2)"/><circle cx="42" cy="32" r="10" fill="var(--s1)"/><path d="M56 46l12 12" stroke="var(--s3)" stroke-width="7" stroke-linecap="round"/></svg>',
  };
  const empty = (kind, title, text, action = '') => `<div class="empty"><b>${title}</b>${text ? `<p>${text}</p>` : ''}${action}</div>`;

  // ---------- toasts ----------
  let toastBox;
  function toast(msg, o = {}) {
    if (!toastBox || !toastBox.isConnected) { toastBox = document.createElement('div'); toastBox.className = 'toasts'; toastBox.setAttribute('role', 'status'); toastBox.setAttribute('aria-live', 'polite'); document.body.append(toastBox); }
    $$('.toast', toastBox).forEach((t) => dismiss(t));
    const life = o.action ? 6000 : o.error ? 4500 : 2600;
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<span class="ok ${o.error ? 'err' : ''}">${ic(o.error ? 'info' : 'check')}</span><span>${U.esc(msg)}</span>${o.action ? `<button type="button">${U.esc(o.action)}</button>` : ''}<i class="life" style="animation-duration:${life}ms"></i>`;
    if (o.action) $('button', t).onclick = () => { dismiss(t); o.onAction?.(); };
    toastBox.append(t);
    t._timer = setTimeout(() => dismiss(t), life);
    t.onmouseenter = () => { clearTimeout(t._timer); $('.life', t).style.animationPlayState = 'paused'; };
    t.onmouseleave = () => { $('.life', t).style.animationPlayState = 'running'; t._timer = setTimeout(() => dismiss(t), 1800); };
  }
  function dismiss(t) { clearTimeout(t._timer); t.classList.add('out'); setTimeout(() => t.remove(), 250); }

  // ---------- sheets ----------
  const stack = [];
  function sheet({ title, sub = '', body = '', foot = '', size = '', cls = '', onClose } = {}) {
    const returnTo = document.activeElement;
    const scrim = document.createElement('div');
    scrim.className = 'scrim' + (/drawer/.test(size) ? ' drawer-scrim' : '');
    scrim.innerHTML = `<div class="sheet ${size} ${cls}" role="dialog" aria-modal="true" aria-labelledby="sh-t-${stack.length}" tabindex="-1"><i class="grab"></i>${title != null ? `<div class="sh"><div><h2 id="sh-t-${stack.length}">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="iconbtn" data-close aria-label="Close">${ic('x')}</button></div>` : ''}<div class="sb">${body}</div>${foot ? `<div class="sf">${foot}</div>` : ''}</div>`;
    const panel = $('.sheet', scrim);
    const api = {
      el: panel, scrim,
      close(result) {
        if (api.closed) return; api.closed = true;
        closePop();
        const i = stack.indexOf(api); if (i > -1) stack.splice(i, 1);
        if (!stack.length) $('.app')?.removeAttribute('inert');
        scrim.classList.add('closing'); panel.classList.add('closing');
        setTimeout(() => scrim.remove(), reduce() ? 0 : 190);
        if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
        onClose?.(result);
      },
      body: (html) => { $('.sb', panel).innerHTML = html; },
      err(msg) { $$('.formerr', panel).forEach((x) => x.remove()); if (!msg) return; const d = document.createElement('div'); d.className = 'formerr'; d.setAttribute('role', 'alert'); d.textContent = msg; $('.sb', panel).append(d); d.scrollIntoView({ block: 'nearest' }); },
    };
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) api.close(); });
    scrim.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) api.close(); });
    document.body.append(scrim);
    $('.app')?.setAttribute('inert', '');
    stack.push(api);
    requestAnimationFrame(() => { const first = $('[autofocus]', panel); (first && !isMobile() ? first : panel).focus({ preventScroll: true }); });
    return api;
  }
  const topSheet = () => stack[stack.length - 1];
  function confirm({ title, text, ok = 'Confirm', danger = false }) {
    return new Promise((res) => {
      const s = sheet({ title, body: `<p class="mut" style="line-height:1.6">${text}</p>`, foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'pri'}" data-ok autofocus>${ok}</button>`, onClose: (r) => res(!!r) });
      $('[data-ok]', s.el).onclick = () => s.close(true);
    });
  }

  // ---------- field errors ----------
  function fieldErr(root, name, msg) {
    const f = $(`[data-field="${name}"]`, root) || $(`#${name}`, root)?.closest('.f');
    if (!f) return false;
    f.classList.remove('bad'); void f.offsetWidth; f.classList.add('bad');
    $('.err', f)?.remove();
    const e = document.createElement('span'); e.className = 'err'; e.setAttribute('role', 'alert'); e.textContent = msg; f.append(e);
    const ctl = $('input,button.pick,textarea', f); ctl?.focus({ preventScroll: false });
    const clear = () => { f.classList.remove('bad'); e.remove(); };
    f.addEventListener('input', clear, { once: true }); f.addEventListener('pick', clear, { once: true });
    return true;
  }
  const clearErrs = (root) => { $$('.f.bad', root).forEach((f) => { f.classList.remove('bad'); $('.err', f)?.remove(); }); };

  // ---------- popovers ----------
  let pop = null;
  function closePop() { if (!pop) return; const p = pop; pop = null; p.el.remove(); p.anchor?.setAttribute('aria-expanded', 'false'); p.onClose?.(); }
  function openPop(anchor, html, { cls = '', onClose, align = 'start', width } = {}) {
    closePop();
    const el = document.createElement('div');
    el.className = 'pop ' + cls; el.innerHTML = html;
    document.body.append(el);
    const place = () => {
      const r = anchor.getBoundingClientRect();
      if (width === 'anchor') el.style.minWidth = r.width + 'px';
      const h = el.offsetHeight, w = el.offsetWidth;
      const up = r.bottom + 8 + h > innerHeight - 8 && r.top - 8 - h > 8;
      el.style.top = (up ? r.top - 8 - h : Math.min(r.bottom + 8, innerHeight - h - 8)) + 'px';
      const left = align === 'end' ? r.right - w : r.left;
      el.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + 'px';
    };
    place();
    anchor.setAttribute('aria-expanded', 'true');
    pop = { el, anchor, onClose, place };
    return el;
  }
  addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && !pop.anchor.contains(e.target)) closePop(); }, true);
  addEventListener('resize', () => closePop());
  addEventListener('scroll', (e) => { if (pop && !pop.el.contains(e.target)) pop.place(); }, true);

  /** Searchable list picker. options: [{value,label,sub,group}] ; extra: {addLabel} */
  function pickList(anchor, { options, value, onPick, search = options.length > 7, addLabel, onAdd, placeholder = 'Search' }) {
    let q = '', hot = 0, items = [];
    const el = openPop(anchor, `${search ? `<label class="search">${ic('search')}<input placeholder="${placeholder}" aria-label="${placeholder}"></label>` : ''}<ul role="listbox"></ul>`, { width: 'anchor' });
    const ul = $('ul', el), inp = $('input', el);
    const draw = () => {
      const ql = q.trim().toLowerCase();
      items = options.filter((o) => !ql || (o.label + ' ' + (o.sub || '') + ' ' + (o.group || '')).toLowerCase().includes(ql));
      if (addLabel) items.push({ value: '__add', label: q.trim() ? `${addLabel} “${q.trim()}”` : addLabel, add: true });
      hot = Math.max(0, Math.min(hot, items.length - 1));
      let g = null;
      ul.innerHTML = items.length ? items.map((o, i) => { const gh = o.group && o.group !== g ? `<div class="grp">${U.esc((g = o.group))}</div>` : ''; return `${gh}<li role="option" data-i="${i}" class="${i === hot ? 'hot' : ''} ${o.add ? 'add' : ''}" aria-selected="${!o.add && String(o.value) === String(value)}">${o.add ? ic('plus') : o.icon || ''}<span>${U.esc(o.label)}</span>${o.sub ? `<small>${U.esc(o.sub)}</small>` : ''}</li>`; }).join('') : '<div class="none">Nothing found</div>';
      $('li.hot', ul)?.scrollIntoView({ block: 'nearest' });
    };
    const choose = (i) => { const o = items[i]; if (!o) return; closePop(); anchor.focus(); if (o.add) onAdd?.(q.trim()); else { onPick(o.value, o); anchor.closest('.f')?.dispatchEvent(new Event('pick')); } };
    const key = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); hot = Math.min(items.length - 1, hot + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hot = Math.max(0, hot - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(hot); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); anchor.focus(); }
      else if (e.key === 'Tab') closePop();
    };
    ul.addEventListener('pointerdown', (e) => e.preventDefault());
    ul.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) choose(+li.dataset.i); });
    ul.addEventListener('pointermove', (e) => { const li = e.target.closest('li'); if (li && +li.dataset.i !== hot) { hot = +li.dataset.i; $$('li', ul).forEach((x) => x.classList.toggle('hot', +x.dataset.i === hot)); } });
    hot = Math.max(0, options.findIndex((o) => String(o.value) === String(value)));
    draw();
    if (inp) { inp.addEventListener('input', () => { q = inp.value; hot = 0; draw(); }); inp.addEventListener('keydown', key); if (!isMobile()) inp.focus(); }
    else { el.tabIndex = -1; el.addEventListener('keydown', key); el.focus(); }
  }

  // ---------- calendar ----------
  function calendar(anchor, { value, onPick, max = U.today(), min }) {
    let month = (value || U.today()).slice(0, 7);
    const el = openPop(anchor, '<div class="cal"></div>', {});
    const draw = () => {
      const [y, m] = month.split('-').map(Number);
      const first = U.weekday(month + '-01'), days = +U.monthEnd(month + '-01').slice(8);
      const T = U.today();
      $('.cal', el).innerHTML = `<div class="hd"><button type="button" data-m="-1" aria-label="Previous month">${ic('chevL')}</button><span>${U.MONTHS[m - 1]} ${y}</span><button type="button" data-m="1" aria-label="Next month" ${month >= max.slice(0, 7) ? 'disabled' : ''}>${ic('chevR')}</button></div><div class="wk">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span>${d}</span>`).join('')}</div><div class="days">${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return `<button type="button" data-d="${d}" class="${d === T ? 'today' : ''}" aria-pressed="${d === value}" ${d > max || (min && d < min) ? 'disabled' : ''} aria-label="${U.fmtDate(d)}">${i + 1}</button>`; }).join('')}</div><div class="qk"><button type="button" data-d="${T}">Today</button><button type="button" data-d="${U.addDays(T, -1)}">Yesterday</button></div>`;
    };
    draw();
    el.addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]'); if (m) { month = U.addMonths(month + '-01', +m.dataset.m).slice(0, 7); draw(); return; }
      const d = e.target.closest('[data-d]'); if (d && !d.disabled) { closePop(); anchor.focus(); onPick(d.dataset.d); anchor.closest('.f')?.dispatchEvent(new Event('pick')); }
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); anchor.focus(); } });
    requestAnimationFrame(() => ($('[aria-pressed=true]', el) || $('.today', el) || $('.days button', el))?.focus());
  }

  // ---------- period picker ----------
  function presets(fy = 7) {
    const T = U.today(), ms = U.monthStart(T), lm = U.addMonths(ms, -1), fys = U.fyStart(T, fy), lfy = U.addMonths(fys, -12);
    return [
      ['month', 'This month', ms, T], ['last', 'Last month', lm, U.addDays(ms, -1)], ['q', 'Last 3 months', U.addMonths(ms, -2), T],
      ['fy', fy === 1 ? 'This year' : 'This fiscal year', fys, T], ['lfy', fy === 1 ? 'Last year' : 'Last fiscal year', lfy, U.addDays(fys, -1)], ['all', 'All time', '2000-01-01', T],
    ];
  }
  function periodLabel(r, fy = 7) {
    const p = presets(fy).find(([, , f, t]) => f === r.from && t === r.to);
    if (p && p[0] !== 'all') return p[1];
    if (p) return 'All time';
    return `${U.fmtDate(r.from, { short: r.from.slice(0, 4) === r.to.slice(0, 4) })} – ${U.fmtDate(r.to)}`;
  }
  function periodPicker(anchor, { value, onPick, fy = 7 }) {
    let from = value.from, to = value.to, edit = 'from', month = value.to.slice(0, 7);
    const el = openPop(anchor, '<div class="period"><div class="pre"></div><div><div class="rng"></div><div class="cal"></div></div></div>', { align: 'end', cls: 'wide' });
    const T = U.today();
    const draw = () => {
      $('.pre', el).innerHTML = presets(fy).map(([k, l, f, t]) => `<button type="button" data-p="${k}" aria-pressed="${f === from && t === to}">${l}</button>`).join('');
      $('.rng', el).innerHTML = `<button type="button" data-e="from" class="${edit === 'from' ? 'on' : ''}">From<b>${U.fmtDate(from)}</b></button><button type="button" data-e="to" class="${edit === 'to' ? 'on' : ''}">To<b>${U.fmtDate(to)}</b></button>`;
      const [y, m] = month.split('-').map(Number), first = U.weekday(month + '-01'), days = +U.monthEnd(month + '-01').slice(8);
      $('.cal', el).innerHTML = `<div class="hd"><button type="button" data-m="-1" aria-label="Previous month">${ic('chevL')}</button><span>${U.MONTHS[m - 1]} ${y}</span><button type="button" data-m="1" aria-label="Next month" ${month >= T.slice(0, 7) ? 'disabled' : ''}>${ic('chevR')}</button></div><div class="wk">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span>${d}</span>`).join('')}</div><div class="days">${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return `<button type="button" data-d="${d}" class="${d === T ? 'today' : ''} ${d > from && d < to ? 'inr' : ''}" aria-pressed="${d === from || d === to}" ${d > T ? 'disabled' : ''}>${i + 1}</button>`; }).join('')}</div>`;
    };
    draw();
    el.addEventListener('click', (e) => {
      const p = e.target.closest('[data-p]'); if (p) { const x = presets(fy).find((y) => y[0] === p.dataset.p); closePop(); anchor.focus(); onPick({ from: x[2], to: x[3] }); return; }
      const ed = e.target.closest('[data-e]'); if (ed) { edit = ed.dataset.e; month = (edit === 'from' ? from : to).slice(0, 7); draw(); return; }
      const m = e.target.closest('[data-m]'); if (m) { month = U.addMonths(month + '-01', +m.dataset.m).slice(0, 7); draw(); return; }
      const d = e.target.closest('[data-d]');
      if (d) {
        const v = d.dataset.d;
        if (edit === 'from') { from = v; if (to < from) to = from; edit = 'to'; draw(); }
        else { if (v < from) { from = v; draw(); return; } to = v; closePop(); anchor.focus(); onPick({ from, to }); }
      }
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); anchor.focus(); } });
  }

  function menu(anchor, items) {
    const el = openPop(anchor, `<div class="menu" role="menu">${items.map((it, i) => (it === '-' ? '<hr>' : `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? ic(it.icon) : ''}${U.esc(it.label)}</button>`)).join('')}</div>`, { align: 'end' });
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { closePop(); items[+b.dataset.i].run(); } });
    el.addEventListener('keydown', (e) => {
      const bs = $$('button', el), i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
      if (e.key === 'Escape') { e.stopPropagation(); closePop(); anchor.focus(); }
    });
    $('button', el)?.focus();
  }

  // ---------- segmented control ----------
  function seg(el) {
    if (!el || el._seg) return; el._seg = true;
    const th = document.createElement('i'); th.className = 'thumb'; el.prepend(th);
    const move = (instant) => { const b = $('[aria-pressed=true]', el); if (!b) return; if (instant) th.style.transition = 'none'; th.style.width = b.offsetWidth + 'px'; th.style.transform = `translateX(${b.offsetLeft}px)`; if (instant) requestAnimationFrame(() => (th.style.transition = '')); };
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $$('button', el).forEach((x) => x.setAttribute('aria-pressed', x === b)); move(); });
    move(true); new ResizeObserver(() => move(true)).observe(el);
  }

  // ---------- numbers ----------
  function countUp(el, to, f = U.money) {
    el.textContent = f(to); return;
    const t0 = performance.now(), ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (n) => { const t = Math.min(1, (n - t0) / ms); el.textContent = f(Math.round(to * ease(t))); if (t < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const grow = (root = document) => requestAnimationFrame(() => requestAnimationFrame(() => $$('[data-w]', root).forEach((i) => (i.style.width = i.dataset.w + '%'))));
  const spark = (vals) => {
    if (vals.length < 2) return '';
    const w = 84, h = 26, lo = Math.min(...vals), hi = Math.max(...vals), sp = hi - lo || 1;
    const pts = vals.map((v, i) => [2 + (i * (w - 4)) / (vals.length - 1), h - 3 - ((v - lo) / sp) * (h - 6)]);
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${smooth(pts)}"/></svg>`;
  };
  const smooth = (p) => p.map(([x, y], i) => (i ? `C${(p[i - 1][0] + x) / 2} ${p[i - 1][1]},${(p[i - 1][0] + x) / 2} ${y},${x} ${y}` : `M${x} ${y}`)).join('');

  // ---------- chart ----------
  function chart(box, { rows, mode = 'bars', label }) {
    box.innerHTML = `<svg role="img" aria-label="${U.esc(label || 'Income and expenses')}"></svg><div class="tip"></div><p class="nodata-t">No entries in this period</p>`;
    const svg = $('svg', box), tip = $('.tip', box);
    let G = null, first = true;
    const draw = () => {
      const w = box.clientWidth, H = box.clientHeight; if (!w) return;
      const L = 44, R = 6, T = 10, B = 26, pw = w - L - R, ph = H - T - B, n = rows.length, g = pw / n;
      const vals = mode === 'net' ? rows.map((r) => r.i - r.x) : rows.flatMap((r) => [r.i, r.x]);
      if (!vals.some(Boolean)) { svg.innerHTML = ''; box.classList.add('nodata'); G = null; return; }
      box.classList.remove('nodata');
      const mx = Math.max(10000, ...vals), mn = Math.min(0, ...vals), span = Math.max(mx, -mn);
      const raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
      const hi = Math.ceil(mx / step) * step, lo = Math.floor(mn / step) * step;
      const y = (v) => T + ph - ((v - lo) / (hi - lo || 1)) * ph, cx = (i) => L + g * i + g / 2;
      let s = '';
      for (let v = lo; v <= hi + 1; v += step) s += `<line class="gl" x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}" ${v === 0 ? 'style="stroke:var(--ink3);opacity:.45"' : ''}/><text class="ax" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${U.compact(v)}</text>`;
      const every = Math.max(1, Math.ceil((n * 56) / pw));
      rows.forEach((r, i) => { if (i % every === 0) s += `<text class="ax" x="${cx(i)}" y="${H - 6}" text-anchor="middle">${U.esc(r.l)}</text>`; });
      s += `<rect class="hl" y="${T}" height="${ph}" width="${g}" rx="8" x="-999"/>`;
      const bar = (x, v, bw, c, i) => (v ? `<rect class="b ${v < 0 ? 'neg' : ''}" style="animation-delay:${Math.min(i, 40) * 12}ms" x="${x}" y="${Math.min(y(v), y(0))}" width="${bw}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" rx="${Math.min(4, bw / 2)}" fill="var(--${c})"/>` : '');
      if (mode === 'bars') { const bw = Math.max(2, Math.min(18, g * 0.34)); rows.forEach((r, i) => { s += bar(cx(i) - bw - 1, r.i, bw, 'chi', i) + bar(cx(i) + 1, r.x, bw, 'chx', i); }); }
      else if (mode === 'net') { const bw = Math.max(3, Math.min(26, g * 0.55)); rows.forEach((r, i) => { const v = r.i - r.x; s += bar(cx(i) - bw / 2, v, bw, v >= 0 ? 'in' : 'out', i); }); }
      else [['chi', 'i'], ['chx', 'x']].forEach(([c, k]) => { const p = rows.map((r, i) => [cx(i), y(r[k])]); if (n > 1) s += `<path class="area" d="${smooth(p)}L${p[n - 1][0]} ${y(0)}L${p[0][0]} ${y(0)}Z" fill="var(--${c})"/><path class="ln" pathLength="1" d="${smooth(p)}" stroke="var(--${c})"/>`; else s += `<circle cx="${p[0][0]}" cy="${p[0][1]}" r="4" fill="var(--${c})"/>`; });
      box.classList.toggle('quiet', !first); first = false;
      svg.setAttribute('viewBox', `0 0 ${w} ${H}`); svg.innerHTML = s;
      G = { L, g, n, cx, w, H };
    };
    const show = (e) => {
      if (!G) return; const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(G.n - 1, Math.floor((e.clientX - r.left - G.L) / G.g))), d = rows[i];
      $('.hl', svg)?.setAttribute('x', G.L + G.g * i);
      tip.innerHTML = `<b>${U.esc(d.full || d.l)}</b><div><span>Income</span><strong>${U.money(d.i)}</strong></div><div><span>Expenses</span><strong>${U.money(d.x)}</strong></div><div><span>Net</span><strong class="${d.i - d.x < 0 ? 'out-c' : ''}">${U.money(d.i - d.x)}</strong></div>`;
      const x = G.cx(i), tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(G.w - tw, x > G.w / 2 ? x - tw - 14 : x + 14)) + 'px';
      tip.style.top = Math.max(0, Math.min(G.H - tip.offsetHeight, e.clientY - r.top - tip.offsetHeight / 2)) + 'px';
      tip.style.opacity = 1; box.classList.add('hover');
    };
    box.onpointermove = show; box.onpointerdown = show;
    box.onpointerleave = (e) => { if (e.pointerType !== 'touch') { tip.style.opacity = 0; box.classList.remove('hover'); } };
    draw();
    const ro = new ResizeObserver(() => draw()); ro.observe(box);
    return { set(o) { if (o.rows) rows = o.rows; if (o.mode) mode = o.mode; first = true; draw(); }, ro };
  }

  return { $, $$, ic, P, avatar, face, facePicker, donut, tone, empty, art, toast, sheet, topSheet, confirm, fieldErr, clearErrs, openPop, closePop, pickList, calendar, periodPicker, periodLabel, presets, menu, seg, countUp, grow, spark, chart, reduce, isMobile, get popOpen() { return !!pop; }, get sheets() { return stack; } };
})();
