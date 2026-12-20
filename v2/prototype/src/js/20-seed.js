/* Shop Pro · starting chart of accounts and sample books */
SP.seed = (() => {
  const U = SP.util, E = SP.engine;

  const acc = (code, name, type, extra = {}) => ({ code, name, type, group: type === 'income' ? 'Sales & income' : type === 'expense' ? 'Expenses' : 'Other', ...extra });

  /** A plain, standard chart for a new book. */
  function starterChart() {
    return [
      ...U.clone(E.CORE),
      { code: 1010, name: 'Bank account', type: 'asset', group: 'Cash & bank', bank: true },
      acc(4010, 'Sales', 'income'), acc(4020, 'Service income', 'income'), acc(4900, 'Other income', 'income'),
      acc(5010, 'Purchases', 'expense'), acc(5020, 'Rent', 'expense'), acc(5030, 'Salaries & wages', 'expense'),
      acc(5040, 'Electricity & utilities', 'expense'), acc(5050, 'Transport', 'expense'), acc(5060, 'Repairs & maintenance', 'expense'),
      acc(5900, 'Other expenses', 'expense'),
    ].sort(U.by((a) => a.code));
  }

  function emptyState({ name = 'Jamal Yaqoob', email = 'jamal@yaqoob.pk', business = 'Yaqoob Enterprises' } = {}) {
    return {
      schema: 1,
      user: { name, email, phone: '', face: 0 },
      business: { id: 'b1', name: business, address: '', phone: '', fyStartMonth: 7, currency: 'PKR', lockDate: '', startDate: U.today() },
      accounts: starterChart(),
      people: [],
      items: [],
      entries: [],
      seq: { entry: 0 },
      prefs: { defaultIncome: 4010, defaultExpense: 5010, defaultBank: 1000 },
      sample: false,
    };
  }

  /** Four and a half months of a printing and stamp-paper shop, ending today. */
  function sampleState() {
    const s = emptyState();
    s.sample = true;
    s.business.address = 'Shop 14, Saddar Road, Karachi';
    s.business.phone = '0300 1234567';
    s.user.phone = '0300 1234567';
    s.accounts = [
      ...U.clone(E.CORE),
      { code: 1010, name: 'UBL current account', type: 'asset', group: 'Cash & bank', bank: true },
      { code: 1020, name: 'Meezan Bank', type: 'asset', group: 'Cash & bank', bank: true },
      { code: 1030, name: 'JazzCash wallet', type: 'asset', group: 'Cash & bank', bank: true },
      { code: 1500, name: 'Shop equipment', type: 'asset', group: 'Fixed assets' },
      acc(4010, 'Photocopy & printing', 'income'), acc(4020, 'Colour printing', 'income'), acc(4030, 'Stamp paper sales', 'income'),
      acc(4040, 'Agreements & documents', 'income'), acc(4050, 'Typing & composing', 'income'), acc(4060, 'Lamination', 'income'),
      acc(4070, 'Stationery sales', 'income'), acc(4080, 'Online services', 'income'),
      acc(5010, 'Paper purchase', 'expense'), acc(5020, 'Stamp paper purchase', 'expense'), acc(5030, 'Toner & ink', 'expense'),
      acc(5040, 'Shop rent', 'expense'), acc(5050, 'Electricity', 'expense'), acc(5060, 'Internet & phone', 'expense'),
      acc(5070, 'Staff salary', 'expense'), acc(5080, 'Repairs & maintenance', 'expense'), acc(5090, 'Tea & refreshments', 'expense'),
      acc(5100, 'Transport', 'expense'), acc(5900, 'Other expenses', 'expense'),
    ].sort(U.by((a) => a.code));
    s.prefs = { defaultIncome: 4010, defaultExpense: 5090, defaultBank: 1000 };

    const P = (name, kind, phone, face) => { const p = { id: 'p' + U.hash(name).toString(36), name, kind, phone, face, note: '', createdAt: '2026-08-01T09:00:00.000Z' }; s.people.push(p); return p.id; };
    const hassan = P('Hassan Traders', 'customer', '0321 4455667', 4);
    const kashif = P('Kashif Property Dealer', 'customer', '0333 2211009', 2);
    const school = P('City Grammar School', 'customer', '021 34567890', 13);
    const ali = P('Ali Raza', 'customer', '0345 7788990', 6);
    const subhaan = P('Subhaan Ahmed', 'customer', '', 14);
    const paper = P('Karachi Paper Mart', 'supplier', '021 32223344', 8);
    const stamp = P('Al-Noor Stamp Vendor', 'supplier', '0300 9988776', 11);
    const toner = P('Tech Toner House', 'supplier', '0312 5566778', 15);
    const imran = P('Imran Bhai', 'lender', '0301 1122334', 9);

    const T = U.today(), start = U.addMonths(U.monthStart(T), -4); // e.g. 1 Aug
    const r = U.rng(20261220);
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    const between = (lo, hi, step = 10) => Math.round((lo + r() * (hi - lo)) / step) * step;
    const entries = []; let no = 0;
    const add = (date, kind, input, memo = '') => entries.push({ id: 'e' + (++no).toString(36) + U.hash(date + no).toString(36).slice(0, 5), no, kind, date, memo, ...(input ? { input: { ...input, amount: Math.round(input.amount) * 100 } } : {}), createdAt: date + 'T10:00:00.000Z' });

    // Opening position
    add(start, 'opening', { account: 1000, amount: 18000 }, 'Opening cash');
    add(start, 'opening', { account: 1010, amount: 85000 }, 'Opening bank balance');
    add(start, 'opening', { account: 1030, amount: 4500 }, 'Opening JazzCash balance');
    add(start, 'opening', { person: hassan, side: 'theyOwe', amount: 6500 }, 'Balance brought forward');
    add(start, 'opening', { person: paper, side: 'iOwe', amount: 12000 }, 'Balance brought forward');
    add(U.addDays(start, 2), 'journal', null, 'Photocopier bought');
    entries[entries.length - 1].lines = [{ acc: 1500, dr: 9500000 }, { acc: 3000, cr: 9500000 }];
    entries[entries.length - 1].memo = 'Photocopier brought into the business';
    add(U.addDays(start, 9), 'loanIn', { person: imran, account: 1010, amount: 60000 }, 'Loan for new printer');

    const sales = [
      [4010, 0.34, 30, 900, ['A4 prints', 'Photocopies', 'Document prints', 'ID card copies']],
      [4020, 0.12, 100, 1200, ['Colour prints', 'Brochure prints', 'Photo prints']],
      [4030, 0.16, 100, 3000, ['Stamp paper Rs 100', 'Stamp paper Rs 300', 'Affidavit stamp paper', 'Stamp paper Rs 1,200']],
      [4040, 0.08, 500, 2500, ['Rent agreement', 'Sale agreement', 'Affidavit', 'Power of attorney']],
      [4050, 0.07, 200, 1200, ['CV typing', 'Urdu composing', 'Application typing']],
      [4060, 0.07, 50, 400, ['ID card lamination', 'Certificate lamination']],
      [4070, 0.1, 40, 800, ['Pens and files', 'Register', 'Envelopes', 'Stapler pins']],
      [4080, 0.06, 100, 600, ['Bill payment', 'Online form', 'Ticket booking']],
    ];
    const pickSale = () => { let x = r(); for (const s of sales) { if ((x -= s[1]) <= 0) return s; } return sales[0]; };
    let cash = 18000;

    for (let d = U.addDays(start, 1); d <= T; d = U.addDays(d, 1)) {
      const wd = U.weekday(d), sunday = wd === 6, isToday = d === T;
      const n = isToday ? 7 : sunday ? 0 : 10 + Math.floor(r() * 9);
      for (let k = 0; k < n; k++) {
        const [code, , lo, hi, notes] = pickSale();
        const amount = between(lo, hi);
        const online = r() < 0.18;
        add(d, 'sale', { category: code, method: online ? 'bank' : 'cash', account: online ? pick([1030, 1030, 1010]) : 1000, amount }, r() < 0.45 ? pick(notes) : '');
        if (!online) cash += amount;
      }
      if (sunday && !isToday) continue;
      // credit customers
      if (r() < 0.28) { const c = pick([hassan, kashif, kashif, school, ali]); const code = c === kashif ? 4040 : c === school ? pick([4010, 4020]) : pick([4010, 4030, 4070]); add(d, 'sale', { category: code, method: 'credit', person: c, amount: between(800, 6500, 50) }, c === school ? 'Exam papers printing' : c === kashif ? 'Agreements on account' : ''); }
      // daily small costs
      if (r() < 0.7) { const a = between(80, 350); add(d, 'expense', { category: 5090, method: 'cash', account: 1000, amount: a }, r() < 0.3 ? 'Tea for customers' : ''); cash -= a; }
      if (r() < 0.12) { const a = between(150, 900); add(d, 'expense', { category: 5100, method: 'cash', account: 1000, amount: a }, pick(['Rickshaw to market', 'Delivery to school', 'Fuel'])); cash -= a; }
      // suppliers
      if (wd === 1 && r() < 0.85) add(d, 'expense', { category: 5010, method: 'credit', person: paper, amount: between(6000, 16000, 100) }, pick(['A4 paper reams', 'Legal size paper', 'A4 and A3 paper']));
      if ((wd === 1 || wd === 3) && r() < 0.8) { const credit = r() < 0.5; const a = between(6000, 14000, 100); add(d, 'expense', { category: 5020, method: credit ? 'credit' : 'cash', ...(credit ? { person: stamp } : { account: 1000 }), amount: a }, 'Stamp paper stock'); if (!credit) cash -= a; }
      if (d.slice(8) === '18') add(d, 'expense', { category: 5030, method: 'credit', person: toner, amount: between(4500, 8000, 100) }, 'Toner cartridges');
      // monthly fixed costs
      if (d.slice(8) === '01') add(d, 'expense', { category: 5070, method: 'bank', account: 1010, amount: 32000 }, 'Salary · Bilal (helper)');
      if (d.slice(8) === '05') add(d, 'expense', { category: 5040, method: 'bank', account: 1010, amount: 28000 }, 'Shop rent');
      if (d.slice(8) === '12') add(d, 'expense', { category: 5050, method: 'bank', account: 1010, amount: between(8500, 14500, 50) }, 'K-Electric bill');
      if (d.slice(8) === '15') add(d, 'expense', { category: 5060, method: 'bank', account: 1030, amount: 3200 }, 'PTCL internet');
      if (d.slice(8) === '10' && d > U.addDays(start, 30)) add(d, 'loanOut', { person: imran, account: 1010, amount: 7500 }, 'Monthly instalment');
      if (r() < 0.025) { const a = between(1500, 6000, 100); add(d, 'expense', { category: 5080, method: 'cash', account: 1000, amount: a }, pick(['Photocopier service', 'Printer roller', 'Fan repair'])); cash -= a; }
      // supplier payments every other Saturday-ish
      if (wd === 5 && r() < 0.8) add(d, 'pay', { person: paper, account: 1010, amount: between(9000, 16000, 500) }, '');
      if (wd === 4 && r() < 0.7) add(d, 'pay', { person: stamp, account: 1010, amount: between(6000, 12000, 500) }, '');
      if (d.slice(8) === '26') add(d, 'pay', { person: toner, account: 1030, amount: between(4000, 7000, 100) }, '');
      // customer receipts (City Grammar School pays slowly)
      if (r() < 0.16) { const c = pick([hassan, kashif, ali, hassan]); const online = r() < 0.4; const a = between(1500, 7000, 100); add(d, 'receive', { person: c, account: online ? 1010 : 1000, amount: a }, ''); if (!online) cash += a; }
      // owner and bank movements
      if (wd === 4 && r() < 0.8) { const a = between(4000, 9000, 500); add(d, 'ownerOut', { account: 1000, amount: a }, pick(['Home expenses', 'Groceries for home', 'Family expenses'])); cash -= a; }
      if (cash > 30000 && r() < 0.6) { const a = Math.floor((cash - 15000) / 1000) * 1000; add(d, 'transfer', { account: 1000, to: pick([1010, 1010, 1010, 1020]), amount: a }, 'Cash deposited'); cash -= a; }
    }
    // Stationery stock: bought from Karachi Paper Mart, sold over the counter at average cost
    const it = (name, sku, unit, price) => { const x = { id: 'i' + U.hash(name).toString(36), name, sku, unit, price: price * 100, income: 4070, archived: false }; s.items.push(x); return x; };
    const items = [it('Ball pen, blue', 'PEN-B', 'pcs', 30), it('File folder', 'FLD', 'pcs', 80), it('Register, 200 pages', 'REG-200', 'pcs', 250), it('Envelope, A4', 'ENV-A4', 'pcs', 15), it('Stapler pins', 'PIN', 'box', 60)];
    const cost = { 'PEN-B': [16, 18], FLD: [42, 48], 'REG-200': [150, 170], 'ENV-A4': [7, 9], PIN: [32, 38] };
    const raw = (date, kind, input, memo = '') => entries.push({ id: 'e' + (++no).toString(36) + U.hash(date + no).toString(36).slice(0, 5), no, kind, date, memo, input, createdAt: date + 'T10:00:00.000Z' });
    const s0 = U.addDays(T, -40);
    const onHand = { [items[0].id]: 120 };
    raw(s0, 'opening', { item: items[0].id, qty: 120, cost: 1600, amount: 0 }, 'Opening stock');
    for (let d = s0; d <= T; d = U.addDays(d, 1)) {
      if (U.weekday(d) === 6) continue;
      if (U.weekday(d) === 2) {
        const rows = items.filter((x) => (onHand[x.id] || 0) < (x.unit === 'box' ? 4 : 40) && r() < 0.85).map((x) => { const [lo, hi] = cost[x.sku]; const qty = x.unit === 'box' ? 12 : pick([60, 100, 100, 120]); onHand[x.id] = (onHand[x.id] || 0) + qty; return { item: x.id, qty, price: between(lo, hi, 1) * 100 }; });
        if (rows.length) { const credit = r() < 0.6; raw(d, 'purchase', { items: rows, amount: rows.reduce((t, x) => t + Math.round(x.qty * x.price), 0), method: credit ? 'credit' : 'cash', ...(credit ? { person: paper } : { account: 1000 }) }, ''); }
      }
      for (let k = 0, n = 1 + Math.floor(r() * 4); k < n; k++) {
        const rows = items.filter(() => r() < 0.35).slice(0, 3).map((x) => { const qty = x.unit === 'box' ? 1 : pick([1, 2, 2, 5, 10]); onHand[x.id] = (onHand[x.id] || 0) - qty; return { item: x.id, qty, price: x.price }; });
        if (rows.length) raw(d, 'sale', { items: rows, amount: rows.reduce((t, x) => t + Math.round(x.qty * x.price), 0), method: 'cash', account: 1000 }, '');
      }
    }

    // a customer advance and an old unpaid school invoice
    add(U.addDays(T, -6), 'receive', { person: subhaan, account: 1000, amount: 3000 }, 'Advance for wedding cards');
    add(U.addDays(T, -1), 'sale', { category: 4020, method: 'credit', person: subhaan, amount: 4800 }, 'Wedding cards · 200');
    add(U.addDays(start, 40), 'receive', { person: school, account: 1010, amount: 5000 }, 'Part payment');

    const book = E.makeBook(s);
    s.entries = book.rebuild(entries);
    s.seq.entry = no;
    // Books closed through the end of the first quarter of the fiscal year
    const q1 = U.addDays(U.addMonths(U.fyStart(T, 7), 3), -1);
    if (q1 > start && q1 < T) book.closeThrough(q1);
    return s;
  }

  return { starterChart, emptyState, sampleState };
})();
