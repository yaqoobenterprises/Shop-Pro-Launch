import { Segmented } from "../../ui/Segmented";
import { PendingNote, money } from "../daily/shared";
import { Link } from "../navigation";
import type { Report } from "./common";
import { FlowDonut } from "./FlowDonut";

/** Where the income came from or the expenses went, and the sum that gives the net profit. */
export function FlowCard({
  report,
  flow,
  onFlow,
}: {
  report: Report;
  flow: "in" | "out";
  onFlow: (flow: "in" | "out") => void;
}) {
  return (
    <section className="card ov-card reveal" style={{ animationDelay: "140ms" }} aria-labelledby="flow-title">
      <div className="card-head">
        <h2 className="card-title" id="flow-title">
          Money in and out
        </h2>
        <Segmented
          label="Show"
          value={flow}
          onValueChange={onFlow}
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
  );
}
