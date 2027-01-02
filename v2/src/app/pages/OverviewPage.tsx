import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  Check,
  CircleCheck,
  Clock,
  HandCoins,
  Landmark,
  Receipt,
} from "lucide-react";
import { billsToRecord } from "../../engine/bills";
import { useBook } from "../../data/hooks";
import type { Book } from "../../engine/book";
import type { Entry, Person } from "../../engine/types";
import { flowTotals, overviewReport } from "../../engine/daily-reports";
import { compare } from "../../engine/indexes";
import { object } from "../../engine/validation";
import { formatMoney } from "../../lib/money";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { Segmented } from "../../ui/Segmented";
import { MoneyFigure } from "../../ui/MoneyFigure";
import { Link, useRouter } from "../navigation";
import {
  HeaderActions,
  PendingNote,
  dateLabel,
  entryTime,
  money,
  periodQuery,
  queryPeriod,
  useQuery,
} from "../daily/shared";
import { describeEntry, kindLabels } from "../describe";
import { PersonAvatar } from "../PersonAvatar";
import { openNewEntry } from "../daily/new-entry";
import { OverviewChart, type ChartMode, type ChartRow } from "../overview/OverviewChart";
import { FlowDonut } from "../overview/FlowDonut";
import { SettleDialog } from "../overview/SettleDialog";

type Report = ReturnType<typeof overviewReport>;
type Due = Report["collect"][number];
type Settle = { kind: "receive" | "pay"; person: Person; owed: number };
/** Below this, cash at the counter is called low and the card offers to move money from the bank. */
const LOW_CASH = 100000;
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dayMonth = (d: string) => dateLabel(d).split(" ").slice(0, 2).join(" ");
const share = (part: number, total: number) =>
  ({ width: `${total > 0 ? Math.max(0, Math.min(1, part / total)) * 100 : 0}%` }) as CSSProperties;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function OverviewPage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery();
  const p = queryPeriod(params, book.today),
    mode = (
      ["bars", "trend", "net"].includes(params.get("chart") ?? "") ? params.get("chart") : "bars"
    ) as ChartMode;
  const report = useMemo(() => overviewReport(book, { from: p.from, to: p.to }), [book, p.from, p.to]);
  const [flow, setFlow] = useState<"in" | "out">("in"),
    [settle, setSettle] = useState<Settle | null>(null),
    [stamp, setStamp] = useState<{ kind: "receive" | "pay"; due: Due } | null>(null);
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), 1100);
    return () => clearTimeout(t);
  }, [stamp]);
  const page = useRevealOnScroll();
  // Before the first real entry (openings do not count) the page is a short checklist, not a wall of zeros.
  const started = useMemo(
    () => [...book.entries.values()].some(e => !e.deleted_at && e.kind !== "opening" && e.kind !== "close"),
    [book],
  );
  const thisMonth = p.from === `${book.today.slice(0, 7)}-01` && p.to === book.today;
  const inPeriod = thisMonth ? "this month" : "in this period";
  const settled = (kind: "receive" | "pay", due: Due) => (full: boolean) => {
    if (full) setStamp({ kind, due });
  };
  const openSettle = (kind: "receive" | "pay", due: Due) =>
    setSettle({ kind, person: due.person, owed: due.amount });
  return (
    <div ref={page} className="daily-stack overview-page">
      <HeaderActions>
        <PeriodPicker
          value={p}
          fyStartMonth={book.organization.fy_start_month}
          onValueChange={p => set(periodQuery(p))}
        />
      </HeaderActions>
      {!started && (
        <div className="ov-row">
          <GettingStarted book={book} />
          <CashCard book={book} report={report} />
        </div>
      )}
      {started && (
        <>
          <section className="ov-kpis" aria-label="Key figures">
            <Kpi
              label={report.net < 0 ? "Net loss" : "Net profit"}
              paisa={report.net}
              hero
              delay={0}
              href="/profit"
            />
            <Kpi label="Income" paisa={report.income} delay={40} href="/profit" />
            <Kpi label="Expenses" paisa={report.expenses} delay={80} href="/profit" />
            <Kpi
              label={report.cash.length > 1 ? "Cash and bank" : "Cash in hand"}
              paisa={report.cashTotal}
              delay={120}
              href="/balance"
            />
          </section>
          <div className="ov-row">
            <ChartCard
              book={book}
              report={report}
              mode={mode}
              endsToday={p.to === book.today}
              onMode={chart => set({ chart: chart === "bars" ? null : chart })}
            />
            <DuesCard
              kind="receive"
              report={report}
              inPeriod={inPeriod}
              stamp={stamp?.kind === "receive" ? stamp.due : null}
              onSettle={due => openSettle("receive", due)}
            />
          </div>
          <div className="ov-row">
            <section
              className="card ov-card reveal"
              style={{ animationDelay: "140ms" }}
              aria-labelledby="flow-title"
            >
              <div className="card-head">
                <h2 className="card-title" id="flow-title">
                  Money in and out
                </h2>
                <Segmented
                  label="Show"
                  value={flow}
                  onValueChange={setFlow}
                  options={[
                    { value: "in", label: "Came in" },
                    { value: "out", label: "Went out" },
                  ]}
                />
              </div>
              <FlowDonut
                key={flow}
                direction={flow}
                rows={report.rows
                  .filter(r => r.type === (flow === "in" ? "income" : "expense"))
                  .map(r => ({
                    id: r.account_id,
                    name: r.name,
                    amount: r.amount,
                    href: `/ledger?account=${r.account_id}`,
                  }))}
              />
              <div
                className="equation number"
                aria-label={`Income ${money(report.income)} minus expenses ${money(report.expenses)} equals ${report.net < 0 ? "net loss" : "net profit"} ${money(report.net)}`}
              >
                <span>
                  <small>Came in</small>
                  {money(report.income)}
                </span>
                <i aria-hidden="true">−</i>
                <span>
                  <small>Went out</small>
                  {money(report.expenses)}
                </span>
                <i aria-hidden="true">=</i>
                <span className={`eq-res${report.net < 0 ? " bad" : ""}`}>
                  <small>{report.net < 0 ? "Net loss" : "Net profit"}</small>
                  {money(report.net)}
                </span>
                <Link className="card-link" href="/profit">
                  Profit account
                </Link>
              </div>
              <PendingNote count={report.pending} />
            </section>
            <DuesCard
              kind="pay"
              report={report}
              inPeriod={inPeriod}
              stamp={stamp?.kind === "pay" ? stamp.due : null}
              onSettle={due => openSettle("pay", due)}
              bills={billsToRecord(book).map(m => m.bill.name)}
            />
          </div>
          <div className="ov-row">
            <RecentCard book={book} onOpen={id => set({ view: id })} />
            <CashCard book={book} report={report} />
          </div>
        </>
      )}
      {settle && (
        <SettleDialog
          kind={settle.kind}
          person={settle.person}
          onClose={() => setSettle(null)}
          onSettled={settled(settle.kind, { person: settle.person, amount: settle.owed, days: 0 })}
        />
      )}
    </div>
  );
}

function Kpi({
  label,
  paisa,
  hero,
  delay,
  href,
}: {
  label: string;
  paisa: number;
  hero?: boolean;
  delay: number;
  href: string;
}) {
  return (
    <Link
      className={`card kpi reveal${hero ? " hero" : ""}`}
      style={{ animationDelay: `${delay}ms` }}
      href={href}
    >
      <h2 className="kpi-label">{label}</h2>
      <p className="kpi-fig number">
        <MoneyFigure paisa={paisa} />
      </p>
    </Link>
  );
}

function GettingStarted({ book }: { book: Book }) {
  const steps = [
    {
      done: book.people.size > 0,
      title: "Add customers and suppliers",
      text: "With what they owe you or you owe them today.",
      href: "/people",
      cta: "Add people",
    },
    {
      done: book.items.size > 0,
      title: "Add your items",
      text: "With the stock you have now. Skip this if you do not track stock.",
      href: "/items",
      cta: "Add items",
    },
    {
      done: false,
      title: "Record today's first sale",
      text: "Cash, bank or on credit. It takes a few seconds.",
      href: "/entry",
      cta: "Record a sale",
    },
  ];
  return (
    <section className="card getting-started reveal" aria-labelledby="start-title">
      <h2 id="start-title">Your books are ready</h2>
      <p className="meta">Three steps and Shop Pro shows your daily numbers here.</p>
      <ol className="start-steps">
        {steps.map((step, n) => (
          <li key={step.title} className={step.done ? "done" : ""}>
            <span className="step-mark" aria-hidden="true">
              {step.done ? <Check /> : n + 1}
            </span>
            <span className="step-text">
              <strong>{step.title}</strong>
              <span className="meta">{step.done ? "Done" : step.text}</span>
            </span>
            {!step.done && (
              <Link className={`button ${n === 2 ? "primary" : "secondary"} md`} href={step.href}>
                {step.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ChartCard({
  book,
  report,
  mode,
  endsToday,
  onMode,
}: {
  book: Book;
  report: Report;
  mode: ChartMode;
  endsToday: boolean;
  onMode: (m: ChartMode) => void;
}) {
  const unit = report.unit,
    last = report.series.length - 1;
  const rows: ChartRow[] = report.series.map((r, i) => {
    const now = i === last && endsToday;
    if (unit === "month")
      return {
        ...r,
        label: MONTH.format(Date.parse(`${r.date}-01T00:00:00Z`))
          .split(" ")[0]!
          .slice(0, 3),
        title: MONTH.format(Date.parse(`${r.date}-01T00:00:00Z`)),
        sub: "",
        now,
      };
    if (unit === "week")
      return { ...r, label: dayMonth(r.date), title: `Week of ${dayMonth(r.date)}`, sub: "", now };
    return {
      ...r,
      label: dayMonth(r.date),
      title: r.date === book.today ? "Today" : WEEKDAY.format(Date.parse(`${r.date}T00:00:00Z`)),
      sub: dayMonth(r.date),
      now,
    };
  });
  const best = rows.reduce((b, r, i) => (r.income > (rows[b]?.income ?? -1) ? i : b), 0),
    profitable = rows.filter(r => r.net > 0).length;
  const word = unit === "day" ? "Days" : unit === "week" ? "Weeks" : "Months";
  return (
    <section
      className="card ov-card ov-chart reveal"
      style={{ animationDelay: "60ms" }}
      aria-labelledby="chart-title"
    >
      <div className="card-head">
        <h2 className="card-title" id="chart-title">
          {mode === "net" ? `Net profit by ${unit}` : "Income and expenses"}
        </h2>
        <Segmented
          label="Chart style"
          value={mode}
          onValueChange={onMode}
          options={[
            { value: "bars", label: "Bars" },
            { value: "trend", label: "Trend" },
            { value: "net", label: "Net" },
          ]}
        />
      </div>
      <div className="chart-legend">
        {mode === "net" ? (
          <>
            <span>
              <i className="sw" style={{ background: "var(--accent)" }} />
              Profit
            </span>
            <span>
              <i className="sw" style={{ background: "var(--neg)" }} />
              Loss
            </span>
          </>
        ) : (
          <>
            <span>
              <i
                className={`sw${mode === "trend" ? " line" : ""}`}
                style={{ background: "var(--chart-in)" }}
              />
              Income
            </span>
            <span>
              <i
                className={`sw${mode === "trend" ? " line" : ""}`}
                style={{ background: "var(--chart-out)" }}
              />
              Expenses
            </span>
          </>
        )}
      </div>
      <OverviewChart
        rows={rows}
        mode={mode}
        unit={unit}
        label={mode === "net" ? "Net profit" : "Income and expenses"}
      />
      {rows.length > 0 && (
        <div className="facts">
          <div>
            <div className="fact-k">Best {unit}</div>
            <div className="fact-v number">
              {money(rows[best]!.income)}
              <small>
                {unit === "week" ? "w/c " : ""}
                {rows[best]!.label}
              </small>
            </div>
          </div>
          <div>
            <div className="fact-k">Average {unit}</div>
            <div className="fact-v number">
              {money(Math.round(report.income / rows.length / 100) * 100)}
              <small>income</small>
            </div>
          </div>
          <div>
            <div className="fact-k">{word} in profit</div>
            <div className="fact-v number">
              {profitable}
              <small>of {rows.length}</small>
            </div>
            <div className="days-dots" aria-hidden="true">
              {rows.map((r, i) => (
                <i key={i} className={r.net > 0 ? "" : r.net < 0 ? "lo" : "flat"} />
              ))}
            </div>
          </div>
        </div>
      )}
      <PendingNote count={report.pending} />
    </section>
  );
}

function DuesCard({
  kind,
  report,
  inPeriod,
  stamp,
  onSettle,
  bills = [],
}: {
  kind: "receive" | "pay";
  report: Report;
  inPeriod: string;
  stamp: Due | null;
  onSettle: (due: Due) => void;
  bills?: string[];
}) {
  const collect = kind === "receive",
    list = collect ? report.collect : report.pay,
    router = useRouter();
  const total = collect ? report.people.receivable : list.reduce((s, r) => s + r.amount, 0);
  const b = collect ? report.buckets : report.payBuckets,
    buckets = [b.d0_30, b.d31_60, b.d61_90, b.d90_plus];
  const late = list.filter(r => r.days > 30).length,
    oldest = list[0];
  const rows = list.slice(0, 5),
    ghost = stamp && !rows.some(r => r.person.id === stamp.person.id) ? stamp : null;
  const title = collect ? "To collect" : "To pay",
    id = collect ? "collect-title" : "pay-title";
  return (
    <section
      className="card ov-card reveal"
      style={{ animationDelay: collect ? "100ms" : "180ms" }}
      aria-labelledby={id}
    >
      <div className="card-head">
        <h2 className="card-title" id={id}>
          {title}
        </h2>
        <Link className="card-link" href={collect ? "/receivables" : "/payables"}>
          {collect ? "Receivables" : "Payables"}
        </Link>
      </div>
      <div className="total-line">
        <p className="figure number">{money(total)}</p>
        <span className="meta">{plural(list.length, collect ? "customer" : "supplier")}</span>
      </div>
      {total > 0 ? (
        <>
          <div
            className="aging"
            role="list"
            aria-label={
              collect
                ? "What customers owe, by days since the sale"
                : "What you owe suppliers, by days since the bill"
            }
          >
            {(["0–30 days", "31–60", "61–90", "90+"] as const).map((name, i) => (
              <div role="listitem" key={name}>
                <div className="age-track">
                  <div className={`age-fill a${i}`} style={share(buckets[i]!, total)} />
                </div>
                <div className="age-k">{name}</div>
                <div className={`age-v number${buckets[i] ? "" : " none"}`}>
                  {buckets[i] ? money(buckets[i]!) : "—"}
                </div>
              </div>
            ))}
          </div>
          {collect ? (
            <p className={`status-line${late ? " warn" : ""}`}>
              {late ? <Clock aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
              {late ? `${late} over 30 days` : "All within 30 days"}
            </p>
          ) : (
            oldest && (
              <p className={`status-line${oldest.days > 30 ? " warn" : " quiet"}`}>
                <Clock aria-hidden="true" />
                {money(oldest.amount)} to {oldest.person.name.split(" ")[0]}, open{" "}
                {plural(oldest.days, "day")}
              </p>
            )
          )}
          <div className="plist" role="list">
            {rows.map(r => (
              <DueRow
                key={r.person.id}
                due={r}
                collect={collect}
                onOpen={() => router.navigate(`/people?id=${encodeURIComponent(r.person.id)}`)}
                onSettle={() => onSettle(r)}
              />
            ))}
            {ghost && <DueRow due={ghost} collect={collect} stamped />}
          </div>
        </>
      ) : ghost ? (
        <div className="plist" role="list">
          <DueRow due={ghost} collect={collect} stamped />
        </div>
      ) : (
        <div className="empty-note">
          <strong>{collect ? "Nobody owes you" : "You owe nobody"}</strong>
          <span>{collect ? "Sales on credit will show here." : "Purchases on credit will show here."}</span>
        </div>
      )}
      {bills.length > 0 && (
        <Link className="bill-nudge" href="/payables#monthly-bills">
          <CalendarClock aria-hidden="true" />
          <span>
            {bills.length === 1 ? "1 bill" : `${bills.length} bills`} to record:{" "}
            {[...new Set(bills)].join(", ")}
          </span>
          <b>Record</b>
        </Link>
      )}
      <div className="foot-row">
        <span>
          {collect ? "Received" : "Paid"} {inPeriod}
        </span>
        <strong className="number">{money(collect ? report.settled.received : report.settled.paid)}</strong>
      </div>
      <PendingNote count={report.balancePending} />
    </section>
  );
}

function DueRow({
  due,
  collect,
  stamped,
  onOpen,
  onSettle,
}: {
  due: Due;
  collect: boolean;
  stamped?: boolean;
  onOpen?: () => void;
  onSettle?: () => void;
}) {
  const late = due.days > 30;
  return (
    <div className={`prow${stamped ? " stamped" : ""}`} role="listitem">
      {!stamped && (
        <button
          className="prow-btn"
          type="button"
          onClick={onOpen}
          aria-label={`${due.person.name}, ${collect ? "owes" : "you owe"} ${money(due.amount)}, open ${plural(due.days, "day")}`}
        />
      )}
      <PersonAvatar person={due.person} size={32} />
      <span className="prow-main">
        <span className="prow-name">{due.person.name}</span>
        <span className={`prow-sub${late ? " warn" : ""}`}>
          {stamped ? "Settled" : `Open ${plural(due.days, "day")}`}
        </span>
      </span>
      <span className="prow-end">
        {!stamped && (
          <button className="act" type="button" onClick={onSettle}>
            {collect ? "Receive" : "Pay"}
          </button>
        )}
        <span className="prow-amt number">{money(due.amount)}</span>
      </span>
      {stamped && (
        <span className="stamp" aria-hidden="true">
          {collect ? "Received" : "Paid"}
        </span>
      )}
    </div>
  );
}

const glyphs = {
  sale: ArrowDownLeft,
  receive: HandCoins,
  owner_in: ArrowDownLeft,
  loan_in: ArrowDownLeft,
  transfer: ArrowLeftRight,
} as Partial<Record<Entry["kind"], typeof Receipt>>;
function RecentCard({ book, onOpen }: { book: Book; onOpen: (id: string) => void }) {
  const entries = useMemo(
    () =>
      [...book.entries.values()]
        .filter(e => !e.deleted_at && e.kind !== "close")
        .sort(compare)
        .reverse()
        .slice(0, 7),
    [book],
  );
  const yesterday = new Date(Date.parse(`${book.today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const people = entries.some(e => e.person_ids.length > 0);
  return (
    <section
      className="card ov-card reveal"
      style={{ animationDelay: "220ms" }}
      aria-labelledby="recent-title"
    >
      <div className="card-head">
        <h2 className="card-title" id="recent-title">
          Recent transactions
        </h2>
        <Link className="card-link" href="/transactions">
          View all
        </Link>
      </div>
      {entries.length ? (
        <div className={`tx-list${people ? "" : " no-people"}`} role="list">
          {entries.map(e => {
            const d = describeEntry(book, e),
              i = object(e.input),
              person = e.person_ids[0] ? book.people.get(e.person_ids[0]) : undefined;
            const from = book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? "")),
              to = book.accounts.get(String(i.to_account_id ?? ""));
            const via =
              e.kind === "transfer"
                ? `${from?.name ?? ""} → ${to?.name ?? ""}`
                : (from?.name ?? (person ? "On credit" : kindLabels[e.kind]));
            const note = e.memo && e.memo !== d.title && e.memo !== kindLabels[e.kind] ? e.memo : "";
            const Icon =
              d.flow === "out"
                ? ArrowUpRight
                : (glyphs[e.kind] ?? (d.flow === "in" ? ArrowDownLeft : Receipt));
            const day =
                e.date === book.today ? "Today" : e.date === yesterday ? "Yesterday" : dayMonth(e.date),
              time = entryTime(e);
            const amount = formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" });
            return (
              <button
                key={e.id}
                type="button"
                role="listitem"
                className="tx"
                onClick={() => onOpen(e.id)}
                aria-label={`${d.title}, ${amount} rupees, ${day}${time ? ` ${time}` : ""}`}
              >
                <span className={`glyph${d.flow === "in" ? " in" : ""}`} aria-hidden="true">
                  <Icon />
                </span>
                <span className="tx-main">
                  <span className="e-title">{d.title}</span>
                  <span className="e-sub">
                    <span>{via}</span>
                    {note && <span className="note-tag">{note}</span>}
                    <span className="e-no">
                      {e.no ? (
                        `#${e.no}`
                      ) : (
                        <>
                          <Clock aria-hidden="true" />
                          Pending
                        </>
                      )}
                    </span>
                  </span>
                </span>
                <span className={`e-person${person ? "" : " none"}`}>
                  {person && (
                    <>
                      <PersonAvatar person={person} size={24} />
                      <span>{person.name}</span>
                    </>
                  )}
                </span>
                <span className="e-when">
                  <b>{day}</b>
                  {time}
                </span>
                <span className={`e-amt number${d.flow === "in" ? " pos" : d.flow === "none" ? " t" : ""}`}>
                  {amount}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="tx-empty meta">No transactions yet. Record a sale and it shows here.</p>
      )}
    </section>
  );
}

function CashCard({ book, report }: { book: Book; report: Report }) {
  const positive = report.cash.reduce((n, r) => n + Math.max(0, r.balance), 0) || 1;
  const today = useMemo(
    () =>
      [...book.entries.values()].filter(e => !e.deleted_at && e.date === book.today && e.kind !== "close"),
    [book],
  );
  const flows = flowTotals(book, today),
    nets = today
      .map(e =>
        (book.lines.get(e.id) ?? []).some(l => {
          const r = book.accounts.get(l.account_id)?.role;
          return r === "cash" || r === "bank";
        })
          ? e
          : null,
      )
      .filter(Boolean) as Entry[];
  const ins = nets.filter(e => flowTotals(book, [e]).incoming > 0).length,
    outs = nets.filter(e => flowTotals(book, [e]).outgoing > 0).length;
  const cash = report.cash.find(r => r.role === "cash"),
    bank = report.cash.filter(r => r.role === "bank").sort((a, b) => b.balance - a.balance)[0];
  const low = !!cash && cash.balance < LOW_CASH && !!bank && bank.balance > 0;
  return (
    <section className="card ov-card reveal" style={{ animationDelay: "260ms" }} aria-labelledby="cash-title">
      <div className="card-head">
        <h2 className="card-title" id="cash-title">
          {report.cash.length > 1 ? "Cash and bank" : "Money you have"}
        </h2>
        <Link className="card-link" href="/balance">
          Balance sheet
        </Link>
      </div>
      <div className="acct-list">
        {report.cash.map(r => {
          const isBank = r.role === "bank",
            Icon = isBank ? Landmark : Banknote;
          return (
            <Link key={r.account_id} className="acct" href={`/ledger?account=${r.account_id}`}>
              <span className="acct-row">
                <span className={`acct-ic${isBank ? " bank" : ""}`} aria-hidden="true">
                  <Icon />
                </span>
                <span className="acct-copy">
                  <span className="acct-name">{r.name}</span>
                  <span className="acct-sub">{isBank ? "Bank account" : "At the shop counter"}</span>
                </span>
                <span className={`acct-amt number${r.balance < 0 ? " tone-neg" : ""}`}>
                  {money(r.balance)}
                  <small>{Math.round((Math.max(0, r.balance) / positive) * 100)}% of total</small>
                </span>
              </span>
              <span className="acct-bar" aria-hidden="true">
                <i className={isBank ? "bank" : ""} style={share(Math.max(0, r.balance), positive)} />
              </span>
            </Link>
          );
        })}
      </div>
      <div className="today-io">
        <div className="io">
          <div className="io-k">
            <ArrowDownLeft aria-hidden="true" />
            Came in today
          </div>
          <div className="io-v number">{money(flows.incoming)}</div>
          <div className="io-c">{plural(ins, "entry", "entries")}</div>
        </div>
        <div className="io">
          <div className="io-k">
            <ArrowUpRight aria-hidden="true" />
            Went out today
          </div>
          <div className="io-v number">{money(flows.outgoing)}</div>
          <div className="io-c">{plural(outs, "entry", "entries")}</div>
        </div>
      </div>
      {low && (
        <div className="nudge">
          <span className="n-ic" aria-hidden="true">
            <Banknote />
          </span>
          <span>
            <strong>Cash in hand is low</strong>
            <span className="number">{money(cash.balance)} at the counter</span>
          </span>
          <button
            type="button"
            className="button secondary sm"
            onClick={() => openNewEntry({ kind: "transfer", from: bank.account_id, to: cash.account_id })}
          >
            Move from {bank.name}
          </button>
        </div>
      )}
      <div className="foot-row">
        <span>Total</span>
        <strong className="number">{money(report.cashTotal)}</strong>
      </div>
      <PendingNote count={report.balancePending} />
    </section>
  );
}

/** Cards already on screen rise in when the page opens; cards further down wait, with their charts,
 *  and rise in once as they scroll into view. */
function useRevealOnScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const cards = [...root.querySelectorAll<HTMLElement>(".reveal")].filter(
      c => c.getBoundingClientRect().top > innerHeight * 0.85,
    );
    cards.forEach(c => {
      c.classList.add("waiting");
      c.style.animationDelay = "0ms";
    });
    const seen = new IntersectionObserver(
      found => {
        for (const f of found)
          if (f.isIntersecting) {
            f.target.classList.remove("waiting");
            seen.unobserve(f.target);
          }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 },
    );
    cards.forEach(c => seen.observe(c));
    return () => seen.disconnect();
  }, []);
  return ref;
}
