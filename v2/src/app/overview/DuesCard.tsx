import { CalendarClock, CircleCheck, Clock } from "lucide-react";
import { PendingNote, money } from "../daily/shared";
import { Link, useRouter } from "../navigation";
import { PersonAvatar } from "../PersonAvatar";
import { plural, share, type Due, type Report } from "./common";

/** What customers owe, or what the shop owes: the total, its age, and the people with the oldest dues. */
export function DuesCard({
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
