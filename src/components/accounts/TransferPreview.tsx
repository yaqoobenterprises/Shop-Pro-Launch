import { ArrowDown, ArrowUpRight } from "lucide-react";
import type { LedgerAccount } from "../../types/ledger";
import { formatPaisa, parseInputToPaisa } from "../../lib/money";

export function TransferPreview({ from, to, amount }: { from?: LedgerAccount; to?: LedgerAccount; amount: string }) {
  const parsed = parseInputToPaisa(amount);
  if (!from || !to || from.id === to.id || !parsed.isValid) return null;
  const sourceAfter = from.balance_paisa - parsed.paisa;
  const destinationAfter = to.balance_paisa + parsed.paisa;
  if (!Number.isSafeInteger(sourceAfter) || !Number.isSafeInteger(destinationAfter)) return <p role="alert">This amount is outside the supported balance range.</p>;
  return <section className="transfer-preview" aria-label="Transfer preview">
    <div className="transfer-preview__heading"><ArrowUpRight size={17} aria-hidden="true" /><span>After posting</span></div>
    <div className="transfer-preview__account"><span>{from.name}<small>{formatPaisa(from.balance_paisa)} now</small></span><strong className="num">{formatPaisa(sourceAfter)}</strong></div>
    <ArrowDown className="transfer-preview__arrow" size={18} aria-hidden="true" />
    <div className="transfer-preview__account"><span>{to.name}<small>{formatPaisa(to.balance_paisa)} now</small></span><strong className="num">{formatPaisa(destinationAfter)}</strong></div>
    <p className="transfer-preview__note">Total balance stays the same.</p>
    {sourceAfter < 0 && <p role="status" className="transfer-preview__warning">{from.name} will have a negative balance.</p>}
  </section>;
}
