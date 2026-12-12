import { ArrowUpRight, Plus, Wallet } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { AnimatedAmount } from "../common/AnimatedAmount";

interface Props { amountPaisa: number; loading: boolean; unavailable: boolean; accountCount: number }

export function OverviewBalanceCard({ amountPaisa, loading, unavailable, accountCount }: Props) {
  const { startNewEntry, setCurrentView } = useApp();
  return <section className="cashbook-balance" aria-label="Current account balance">
    <div className="cashbook-balance__label"><Wallet size={19} aria-hidden="true" /><span>Current account balance</span></div>
    <strong className="cashbook-balance__amount num"><AnimatedAmount amountPaisa={amountPaisa} loading={loading} error={unavailable} /></strong>
    <div className="cashbook-balance__footer">
      <button type="button" onClick={() => setCurrentView("accounts")}>{loading || unavailable ? "View accounts" : `${accountCount} active ${accountCount === 1 ? "account" : "accounts"}`}<ArrowUpRight size={15} aria-hidden="true" /></button>
      <button type="button" className="cashbook-balance__add" onClick={startNewEntry} aria-label="New entry"><Plus size={22} aria-hidden="true" /></button>
    </div>
  </section>;
}
