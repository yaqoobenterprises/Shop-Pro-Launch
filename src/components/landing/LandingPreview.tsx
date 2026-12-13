import { ArrowDownLeft, ArrowUpRight, Banknote, Store } from "lucide-react";
import { formatPaisa } from "../../lib/money";
import { FinancialMetric } from "../common/FinancialMetric";

const sampleEntries = [
  { title: "Counter sales", account: "Cash drawer", amount: 1845000 },
  { title: "Paper and packaging", account: "Business bank", amount: -575000 },
  { title: "Card receipts", account: "Business bank", amount: 725000 },
] as const;

export function LandingPreview() {
  return <section className="landing-sample" aria-label="Sample Shop Pro overview">
    <header>
      <span className="landing-sample__identity"><Store size={18} aria-hidden="true" /> Corner Supply Co.</span>
      <small>Sample shop</small>
    </header>
    <div className="landing-sample__body">
      <div className="landing-sample__totals">
        <FinancialMetric label="Income" amountPaisa={2570000} icon={ArrowDownLeft} state="ready" tone="income" />
        <FinancialMetric label="Expenses" amountPaisa={575000} icon={ArrowUpRight} state="ready" tone="expense" />
      </div>
      <h2>Recent entries</h2>
      <ul>{sampleEntries.map(entry => <li key={entry.title}>
        <span className="landing-sample__marker"><Banknote size={17} aria-hidden="true" /></span>
        <span><strong>{entry.title}</strong><small>{entry.account}</small></span>
        <strong className="num">{formatPaisa(entry.amount)}</strong>
      </li>)}</ul>
    </div>
  </section>;
}
