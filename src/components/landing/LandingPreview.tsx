import React, { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
} from "lucide-react";

const MONTHS = [
  { month: "May", income: 82000, expense: 52000 },
  { month: "Jun", income: 96000, expense: 61000 },
  { month: "Jul", income: 105000, expense: 77000 },
  { month: "Aug", income: 117000, expense: 72000 },
  { month: "Sep", income: 108000, expense: 80000 },
  { month: "Oct", income: 144000, expense: 95000 },
] as const;

const formatSample = (amount: number) =>
  "Rs " + new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(amount);

// Animate only the existing illustrative public figures, never financial records.
function SampleCount({ amount }: { amount: number }) {
  const [display, setDisplay] = useState(amount);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (media?.matches || typeof requestAnimationFrame === "undefined") return;
    let frame = 0;
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const progress = Math.min(1, Math.max(0, (now - start - 500) / 1400));
      setDisplay(Math.round(amount * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    const stop = () => { cancelAnimationFrame(frame); setDisplay(amount); };
    frame = requestAnimationFrame(tick);
    media?.addEventListener?.("change", stop);
    return () => { cancelAnimationFrame(frame); media?.removeEventListener?.("change", stop); };
  }, [amount]);
  return <strong><span aria-hidden="true">{formatSample(display)}</span><span className="sr-only">{formatSample(amount)}</span></strong>;
}

/** An illustrative interface, never connected to customer data. */
export const LandingPreview: React.FC = () => (
  <section className="aq-preview" aria-label="Sample accounting workspace" aria-describedby="landing-preview-description">
    <p id="landing-preview-description" className="sr-only">Illustrative figures, not live transactions.</p>
    <div className="aq-preview__body">
      <div className="aq-preview__section-title">
        <h2>Overview</h2>
      </div>

      <div className="aq-preview__metrics">
        <article className="aq-preview__metric aq-preview__metric--primary">
          <div className="aq-preview__metric-label"><span>Cash & bank</span><Wallet size={15} aria-hidden="true" /></div>
          <SampleCount amount={268400} />
          <small>All accounts</small>
        </article>
        <article className="aq-preview__metric">
          <div className="aq-preview__metric-label"><span>Net result</span><ArrowUpRight size={15} aria-hidden="true" /></div>
          <SampleCount amount={49000} />
          <small>Income less expenses</small>
        </article>
      </div>

      <div className="aq-preview__chart-panel">
        <div className="aq-preview__chart-heading">
          <h3>Income & expenses</h3>
        </div>
        <div className="aq-preview__legend" aria-hidden="true">
          <span><i className="aq-preview__legend-income" /> Income</span>
          <span><i className="aq-preview__legend-expense" /> Expenses</span>
        </div>
        <div className="aq-preview__plot" aria-hidden="true">
          {MONTHS.map((item) => (
            <div className="aq-preview__group" key={item.month}>
              <div className="aq-preview__bars">
                <span className="aq-preview__bar aq-preview__bar--income" style={{ height: String(item.income / 1600) + "%" }} />
                <span className="aq-preview__bar aq-preview__bar--expense" style={{ height: String(item.expense / 1600) + "%" }} />
              </div>
              <span className="aq-preview__month">{item.month}</span>
            </div>
          ))}
        </div>
        <table className="sr-only">
          <caption>Illustrative monthly income and expense amounts in Pakistani rupees</caption>
          <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th></tr></thead>
          <tbody>
            {MONTHS.map((item) => (
              <tr key={item.month}>
                <th scope="row">{item.month}</th>
                <td>{formatSample(item.income)}</td>
                <td>{formatSample(item.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="aq-preview__recent">
        <div className="aq-preview__recent-heading">
          <h3>Recent activity</h3>
        </div>
        <div className="aq-preview__transaction">
          <span className="aq-preview__tx-icon aq-preview__tx-icon--income"><ArrowDownLeft size={15} aria-hidden="true" /></span>
          <span className="aq-preview__tx-label">Customer payment<small>Cash account</small></span>
          <strong className="aq-preview__tx-positive">+{formatSample(18500)}</strong>
        </div>
        <div className="aq-preview__transaction">
          <span className="aq-preview__tx-icon aq-preview__tx-icon--expense"><ArrowUpRight size={15} aria-hidden="true" /></span>
          <span className="aq-preview__tx-label">Office supplies<small>Cash account</small></span>
          <strong>−{formatSample(3200)}</strong>
        </div>
      </div>
    </div>
  </section>
);
