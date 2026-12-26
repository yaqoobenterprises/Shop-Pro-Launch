import type { Book } from "./book";
import type { Entry, Line, Account } from "./types";
import { averageValue, fail, issueCost, LIMIT, round, safe, valueAt } from "./math";
import { compare } from "./indexes";
import { billEntry } from "./bills";
import { object, uuid, integer, quantity } from "./validation";

/** Derive without changing the book. Local lines participate in later lines' costing. */
export function derive(
  book: Book,
  e: Entry,
): { lines: Line[]; amount: number } {
  try {
    return deriveLines(book, e);
  } catch (error) {
    if (error instanceof RangeError) fail("amount", "Enter an amount");
    throw error;
  }
}
function deriveLines(book: Book, e: Entry): { lines: Line[]; amount: number } {
  if (e.kind === "close")
    return { lines: book.lines.get(e.id) ?? [], amount: e.amount };
  if (!e.input || typeof e.input !== "object" || Array.isArray(e.input))
    fail("invalid", "Check the entry details");
  const i = object(e.input),
    lines: Line[] = [];
  let person = uuid(i, "person_id"),
    money = uuid(i, "money_account_id"),
    total = 0;
  if (money) book.moneyAccount(money);
  const role = (r: Parameters<Book["roleAccount"]>[0]) =>
    book.roleAccount(r).id;
  const put = (
    account: string,
    p: string | null,
    item: string | null,
    q: number | null,
    dr: number,
    cr: number,
  ) => {
    if (!dr && !cr && (!item || !q)) return;
    if (![dr, cr].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= LIMIT))
      fail("amount", "Enter an amount");
    lines.push({
      id: lines.length + 1,
      org_id: e.org_id,
      entry_id: e.id,
      entry_no: e.no,
      date: e.date,
      account_id: account,
      person_id: p,
      item_id: item,
      qtyMilli: q,
      debit: dr,
      credit: cr,
    });
  };
  const bal = (r: Parameters<typeof role>[0], p: string | null) =>
    safe(
      BigInt(book.balance(role(r), p, e)) +
        lines
          .filter((l) => l.account_id === role(r) && (!p || l.person_id === p))
          .reduce((v, l) => v + BigInt(l.debit) - BigInt(l.credit), 0n),
    );
  const stock = (id: string) => {
    const s = { ...book.stock(id, e) };
    for (const l of lines)
      if (l.item_id === id && l.account_id === role("inventory")) {
        s.qtyMilli = safe(BigInt(s.qtyMilli) + BigInt(l.qtyMilli ?? 0));
        s.value = safe(BigInt(s.value) + BigInt(l.debit) - BigInt(l.credit));
        if ((l.qtyMilli ?? 0) > 0 && l.debit > 0) {
          s.lastValue = l.debit;
          s.lastQtyMilli = l.qtyMilli!;
        }
      }
    return s;
  };
  const control = (a: Account, p: string | null) => book.controlPerson(a, p);
  const selling = e.kind === "sale" || e.kind === "sale_return";
  if (selling || e.kind === "purchase" || e.kind === "purchase_return") {
    if ("items" in i) {
      if (!Array.isArray(i.items)) fail("item", "Choose an item");
      for (const source of i.items) {
        const row = object(source),
          it = book.item(uuid(row, "item_id")),
          q = quantity(row);
        // Goods bought for one price (12 for Rs 1,000) carry that price as the row's amount.
        const value = !selling && "amount" in row
          ? integer(row, "amount", 0)
          : valueAt(q, integer(row, selling ? "unit_price" : "unit_cost", 0));
        total = safe(BigInt(total) + BigInt(value));
        if (total > LIMIT) fail("amount", "Enter an amount");
        if (e.kind === "sale") {
          book.account(it.income_account_id, "income");
          put(it.income_account_id, null, null, null, 0, value);
          // Audit F-001: never sell stock that is not there; its cost would be a guess.
          if (stock(it.id).qtyMilli < q) fail("stock", `Not enough ${it.name} in stock`);
          const cost = issueCost(stock(it.id), q);
          put(role("cogs"), null, null, null, cost, 0);
          put(role("inventory"), null, it.id, -q, 0, cost);
        } else if (e.kind === "sale_return") {
          // Goods come back: sales go down by the price, stock comes back at its average cost.
          book.account(it.income_account_id, "income");
          put(it.income_account_id, null, null, null, value, 0);
          const saleId = uuid(i, "sale_id");
          const price = integer(row, "unit_price", 0);
          // Audit A4: no return can bring back more than was sold and not yet returned, counting counter
          // returns, returns of a known sale and the earlier rows of this entry together.
          const checkFree = () => {
            const free = soldNotReturned(book, e, it.id, role("inventory"), lines);
            if (q > free) fail("qty", `Only ${Math.max(free, 0) / 1000} ${it.name} sold and not yet returned`);
          };
          let cost: number;
          if (saleId === null) {
            checkFree();
            // Without the sale, the most it was ever sold for is the most that can be paid back.
            const most = highestPrice(book, e, it.id);
            if (price > most) fail("amount", `The return price cannot be more than ${rs(most)}, the highest price ${it.name} was sold for`);
            cost = averageValue(stock(it.id), q);
          } else {
            cost = returnCost(book, e, saleId, it.id, it.name, q, role("inventory"), person, price, lines);
            checkFree();
          }
          put(role("inventory"), null, it.id, q, cost, 0);
          put(role("cogs"), null, null, null, 0, cost);
        } else if (e.kind === "purchase_return") {
          // Goods go back at their average cost; a refund above or below it goes to cost of goods sold.
          // Audit A2: goods that are not in stock cannot go back.
          const onHand = stock(it.id).qtyMilli;
          if (onHand < q) fail("stock", `Only ${Math.max(onHand, 0) / 1000} ${it.name} in stock to return`);
          const cost = issueCost(stock(it.id), q);
          put(role("inventory"), null, it.id, -q, 0, cost);
          put(role("cogs"), null, null, null, Math.max(cost - value, 0), Math.max(value - cost, 0));
        } else put(role("inventory"), null, it.id, q, value, 0);
      }
    }
    if ((e.kind === "purchase" || e.kind === "purchase_return") && (!Array.isArray(i.items) || !i.items.length))
      fail("item", "Choose an item");
    if (selling && "amount" in i) {
      const amount = integer(i, "amount"),
        a = book.account(uuid(i, "income_account_id"), "income");
      if (e.kind === "sale") put(a.id, null, null, null, 0, amount);
      else put(a.id, null, null, null, amount, 0);
      total = safe(BigInt(total) + BigInt(amount));
    }
    if ((selling && total <= 0) || total > LIMIT)
      fail("amount", "Enter an amount");
    if (person)
      book.person(person, selling ? "customer" : "supplier");
  } else if (
    e.kind === "stock_adjust" ||
    (e.kind === "opening" && "item_id" in i)
  ) {
    const it = book.item(uuid(i, "item_id")),
      q = quantity(i, e.kind === "stock_adjust");
    let value: number;
    if (q > 0) {
      if (i.unit_cost !== undefined && i.unit_cost !== null)
        value = valueAt(q, integer(i, "unit_cost", 0));
      else if (e.kind === "opening") fail("amount", "Enter an amount");
      else value = averageValue(stock(it.id), q);
      put(role("inventory"), null, it.id, q, value, 0);
      put(
        role(e.kind === "opening" ? "capital" : "cogs"),
        null,
        null,
        null,
        0,
        value,
      );
    } else {
      // Audit A3: stock cannot be adjusted below zero.
      const onHand = stock(it.id).qtyMilli;
      if (onHand < -q) fail("qty", `Only ${Math.max(onHand, 0) / 1000} ${it.name} in stock`);
      value = issueCost(stock(it.id), -q);
      put(role("cogs"), null, null, null, value, 0);
      put(role("inventory"), null, it.id, q, 0, value);
    }
    total = value;
  } else if (e.kind === "journal") {
    if (!Array.isArray(i.lines) || i.lines.length < 2 || i.lines.length > 60)
      fail("invalid", "Enter 2 to 60 lines");
    for (const source of i.lines) {
      const row = object(source),
        a = book.account(uuid(row, "account_id"));
      if (a.role === "inventory")
        fail("account", "Use a stock adjustment for inventory");
      person = uuid(row, "person_id");
      control(a, person);
      const dr = integer(row, "debit", 0),
        cr = integer(row, "credit", 0);
      if (dr > 0 === cr > 0) fail("amount", "Enter one amount on each line");
      put(a.id, person, null, null, dr, cr);
      total = safe(BigInt(total) + BigInt(dr));
    }
    const diff = lines.reduce(
      (v, l) => v + BigInt(l.debit) - BigInt(l.credit),
      0n,
    );
    if (diff) {
      fail("unbalanced", `Debits and credits differ by ${rs(diff < 0n ? -diff : diff)}`);
    }
  } else {
    total = integer(i, "amount");
    switch (e.kind) {
      case "expense": {
        const a = book.account(uuid(i, "expense_account_id"), "expense", true);
        put(a.id, null, null, null, total, 0);
        if (person) book.person(person, "supplier");
        // A monthly bill is recorded once per month, whichever device gets there first.
        const bill = uuid(i, "bill_id");
        if (bill) {
          if (typeof i.bill_month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(i.bill_month)) fail("month", "Choose a month");
          const twin = billEntry(book, bill, i.bill_month, e.id);
          if (twin) fail("bill", `This bill is already recorded for that month${twin.no ? `, in entry #${twin.no}` : ""}`);
        }
        break;
      }
      case "receive": {
        book.person(person, "customer");
        book.moneyAccount(money);
        const split = Math.min(total, Math.max(0, bal("receivable", person)));
        put(money!, null, null, null, total, 0);
        put(role("receivable"), person, null, null, 0, split);
        put(role("customer_advance"), person, null, null, 0, total - split);
        break;
      }
      case "pay": {
        book.person(person, "supplier");
        book.moneyAccount(money);
        const split = Math.min(total, Math.max(0, -bal("payable", person)));
        put(role("payable"), person, null, null, split, 0);
        put(role("supplier_advance"), person, null, null, total - split, 0);
        put(money!, null, null, null, 0, total);
        break;
      }
      case "transfer": {
        money = book.moneyAccount(uuid(i, "from_account_id")).id;
        const other = book.moneyAccount(uuid(i, "to_account_id")).id;
        if (money === other)
          fail("money_account", "Choose two different accounts");
        put(other, null, null, null, total, 0);
        put(money, null, null, null, 0, total);
        break;
      }
      case "owner_in":
      case "owner_out":
      case "loan_in":
      case "loan_out": {
        book.moneyAccount(money);
        let other: string;
        if (e.kind === "loan_in" || e.kind === "loan_out") {
          book.person(person, "lender");
          other = role("loan");
        } else {
          person = null;
          other = role(e.kind === "owner_in" ? "capital" : "drawings");
        }
        if (e.kind === "owner_in" || e.kind === "loan_in") {
          put(money!, null, null, null, total, 0);
          put(other, person, null, null, 0, total);
        } else {
          put(other, person, null, null, total, 0);
          put(money!, null, null, null, 0, total);
        }
        break;
      }
      case "opening": {
        const a = book.account(uuid(i, "account_id"));
        if (
          a.type === "income" ||
          a.type === "expense" ||
          ["capital", "profit", "inventory", "cogs"].includes(a.role ?? "")
        )
          fail(
            "account",
            "Opening balances are for assets, liabilities and equity",
          );
        control(a, person);
        const side = i.side ?? a.normal;
        if (side !== "dr" && side !== "cr")
          fail("invalid", "Choose debit or credit");
        const dr = side === "dr" ? total : 0,
          cr = total - dr;
        put(a.id, person, null, null, dr, cr);
        put(role("capital"), null, null, null, cr, dr);
        break;
      }
      default:
        fail("kind", "Choose an entry type");
    }
  }
  if (e.kind === "sale") {
    if (money) put(money, null, null, null, total, 0);
    else {
      if (!person) fail("person", "Choose a customer for a credit sale");
      book.person(person, "customer");
      const split = Math.min(
        total,
        Math.max(0, -bal("customer_advance", person)),
      );
      put(role("customer_advance"), person, null, null, split, 0);
      put(role("receivable"), person, null, null, total - split, 0);
    }
  } else if (e.kind === "sale_return") {
    // Refund, or reduce what the customer owes; anything beyond their dues is kept as their advance.
    if (money) put(money, null, null, null, 0, total);
    else {
      if (!person) fail("person", "Choose the customer, or cash or bank for a refund");
      book.person(person, "customer");
      const split = Math.min(total, Math.max(0, bal("receivable", person)));
      put(role("receivable"), person, null, null, 0, split);
      put(role("customer_advance"), person, null, null, 0, total - split);
    }
  } else if (e.kind === "purchase_return") {
    // Refund, or reduce what we owe the supplier; anything beyond our dues becomes their advance to us.
    if (money) put(money, null, null, null, total, 0);
    else {
      if (!person) fail("person", "Choose the supplier, or cash or bank for a refund");
      book.person(person, "supplier");
      const split = Math.min(total, Math.max(0, -bal("payable", person)));
      put(role("payable"), person, null, null, split, 0);
      put(role("supplier_advance"), person, null, null, total - split, 0);
    }
  } else if (e.kind === "purchase" || e.kind === "expense") {
    if (money) put(money, null, null, null, 0, total);
    else {
      book.person(person, "supplier");
      const split = Math.min(
        total,
        Math.max(0, bal("supplier_advance", person)),
      );
      put(role("supplier_advance"), person, null, null, 0, split);
      put(role("payable"), person, null, null, 0, total - split);
    }
  }
  return { lines, amount: total };
}

/** Audit F-001 (mirrors private.derive): a return of a known sale takes back exactly that sale's
    cost. Earlier returns of the same sale count first; the last unit carries the rounding remainder. */
function returnCost(book: Book, e: Entry, saleId: string, itemId: string, itemName: string, q: number, inventory: string,
  person: string | null, price: number, own: Line[]): number {
  const sale = book.entries.get(saleId);
  if (!sale || sale.kind !== "sale") fail("sale", "Choose the original sale");
  if (sale.deleted_at) fail("sale", `Sale #${sale.no} has returns. Delete them first`);
  if (compare(sale, e) > 0) fail("sale", "The return must be on or after the sale date");
  const item = (l: Line) => l.item_id === itemId && l.account_id === inventory;
  const sold = (book.lines.get(sale.id) ?? []).filter(item);
  const soldQ = -sold.reduce((n, l) => n + (l.qtyMilli ?? 0), 0), soldCost = sold.reduce((n, l) => n + l.credit, 0);
  if (soldQ <= 0) fail("item", `${itemName} is not on sale #${sale.no}`);
  // Audit A5: the return belongs to the sale's customer and cannot pay back more than the sale price.
  const saleInput = object(sale.input), salePerson = uuid(saleInput, "person_id");
  if (salePerson !== person)
    fail("person", salePerson === null ? `Sale #${sale.no} was a cash sale. Refund it from cash or bank` : `This return must go to the customer on sale #${sale.no}`);
  const prices = (Array.isArray(saleInput.items) ? saleInput.items : []).map(object)
    .filter(r => uuid(r, "item_id") === itemId).map(r => Number(r.unit_price));
  const maxPrice = prices.length ? Math.max(...prices) : 0;
  if (price > maxPrice) fail("amount", `The return price cannot be more than ${rs(maxPrice)}, the price on sale #${sale.no}`);
  let backQ = 0, backCost = 0;
  for (const l of own.filter(item)) { backQ += l.qtyMilli ?? 0; backCost += l.debit; }
  for (const r of book.entries.values()) {
    if (r.kind !== "sale_return" || r.deleted_at || r.id === e.id || uuid(object(r.input), "sale_id") !== sale.id || compare(r, e) >= 0) continue;
    for (const l of (book.lines.get(r.id) ?? []).filter(item)) { backQ += l.qtyMilli ?? 0; backCost += l.debit; }
  }
  const left = soldQ - backQ;
  if (q > left) fail("qty", `Only ${left / 1000} left to return from sale #${sale.no}`);
  return q === left ? safe(BigInt(soldCost) - BigInt(backCost)) : safe(round(BigInt(soldCost) * BigInt(q), BigInt(soldQ)));
}

/** Audit A4 (mirrors private.derive): quantity of an item sold before this entry and not yet returned. */
function soldNotReturned(book: Book, e: Entry, itemId: string, inventory: string, own: Line[]): number {
  let net = 0;
  for (const r of book.entries.values()) {
    if ((r.kind !== "sale" && r.kind !== "sale_return") || r.deleted_at || r.id === e.id || compare(r, e) >= 0) continue;
    for (const l of book.lines.get(r.id) ?? []) if (l.item_id === itemId && l.account_id === inventory) net -= l.qtyMilli ?? 0;
  }
  for (const l of own) if (l.item_id === itemId && l.account_id === inventory) net -= l.qtyMilli ?? 0;
  return net;
}

/** The highest unit price an item was sold for before this entry; 0 when it never was. */
function highestPrice(book: Book, e: Entry, itemId: string): number {
  let most = 0;
  for (const r of book.entries.values()) {
    if (r.kind !== "sale" || r.deleted_at || r.id === e.id || !r.item_ids.includes(itemId) || compare(r, e) >= 0) continue;
    const rows = object(r.input).items;
    for (const row of (Array.isArray(rows) ? rows : []).map(object)) if (uuid(row, "item_id") === itemId) most = Math.max(most, Number(row.unit_price));
  }
  return most;
}

/** Mirrors private.rs: "Rs 1,234.50". */
function rs(paisa: bigint | number): string {
  const n = BigInt(paisa);
  return `Rs ${(n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(n % 100n).toString().padStart(2, "0")}`;
}
