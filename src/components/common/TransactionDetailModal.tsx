import React from "react";
import { Modal } from "./Modal";
import type { Transaction } from "../../types/ledger";
import { receiptAmount, receiptRecordedAt, receiptTypeLabel } from "../../lib/receiptPresentation";
import { getCurrencyConfig } from "../../regional/currencies";
import { useRegion } from "../../regional/region";
import { useI18n } from "../../i18n";
import { isFeatureEnabled } from "../../config/features";
import { TransactionPrintReceipt } from "./TransactionPrintReceipt";
import { TransactionReceiptDetails } from "./TransactionReceiptDetails";
import { TransactionReceiptAudit } from "./TransactionReceiptAudit";
import { ArrowDownLeft, ArrowUpRight, Landmark, Wallet, Scale, Ban, Edit2, Printer, RotateCcw } from "lucide-react";

export interface TransactionDetailModalProps {
  transaction: Transaction | null;
  isOpen: boolean;
  onClose: () => void;
  canManage?: boolean;
  onEdit?: (tx: Transaction) => void;
  onVoid?: (tx: Transaction) => void;
  onRestore?: (tx: Transaction) => void;
  onOpenCustomer?: (customerId: string) => void;
}

export const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
  transaction, isOpen, onClose, canManage = false, onEdit, onVoid, onRestore, onOpenCustomer,
}) => {
  const { region } = useRegion();
  const { t } = useI18n();
  if (!transaction) return null;
  const isVoided = transaction.status === "voided";
  const creditSource = Boolean(transaction.source_kind && transaction.source_kind !== 'cashbook');
  const peopleEnabled=isFeatureEnabled("accounting");
  const personId=transaction.customer_id || (peopleEnabled ? transaction.supplier_id : undefined);
  const editable = canManage && !creditSource;
  const typeLabel = receiptTypeLabel(transaction);
  const Icon = transaction.type === "income" || transaction.type === 'customer_receipt' || transaction.type === 'loan_borrowed' ? ArrowDownLeft
    : transaction.type === "expense" || transaction.type === "loan_lent" ? ArrowUpRight
    : transaction.type === "capital_in" ? Landmark
    : transaction.type === "withdrawal" ? Wallet : Scale;
  const tone = isVoided ? "voided" : transaction.type === "income" ? "income"
    : transaction.type === "expense" ? "expense" : "other";
  return <Modal isOpen={isOpen} onClose={onClose} title="Entry receipt"
    description={`ID: ${transaction.id.slice(0, 8)}…`} maxWidth="lg">
    <div className="sp-receipt">
      <TransactionPrintReceipt transaction={transaction} typeLabel={typeLabel} isVoided={isVoided}
        receiptDescription={transaction.raw_text || transaction.category_name || typeLabel} />
      <div className="sp-receipt-hero" data-tone={tone}>
        <div className="sp-receipt-amount" data-wide={receiptAmount(transaction).length > 22}>
          <strong>{receiptAmount(transaction)}</strong>
          <small>{getCurrencyConfig(region.currency)?.name || region.currency}</small>
        </div>
        <div className="sp-receipt-identity">
          <span className="sp-receipt-icon"><Icon size={20} aria-hidden="true" /></span>
          <div><strong>{transaction.category_name || typeLabel}</strong><p>{typeLabel}</p></div>
          <span className="sp-receipt-status">{isVoided ? "Voided" : "Active"}</span>
        </div>
      </div>
      {isVoided && <div className="sp-receipt-void" role="note">
        <Ban size={18} aria-hidden="true" />
        <div><strong>{t("transaction.voided")}</strong>
          <p>{t("transaction.reason")} {transaction.void_reason || "No reason specified"}</p>
          {transaction.voided_at && <p>Voided at: {receiptRecordedAt(transaction.voided_at)}</p>}
        </div>
      </div>}
      <TransactionReceiptDetails transaction={transaction} />
      {creditSource && <p className="text-sm text-text-muted">{transaction.source_kind === 'loan_lent' ? 'Loan principal reduces Cash/Bank and increases receivables; no expense is recorded.' : transaction.source_kind === 'loan_borrowed' ? 'Loan principal increases Cash/Bank and payables; no income is recorded.' : transaction.source_kind === 'credit_bill' ? (transaction.type==="asset_purchase" ? 'This purchase increases equipment and the amount owed.' : 'This expense is recorded without directly reducing Cash/Bank.') : transaction.source_kind === 'supplier_payment' ? 'This payment reduces Cash/Bank and settles debt or creates an advance. It does not generate expense again.' : transaction.source_kind === 'credit_sale'
        ? 'This sale generates income without directly increasing Cash/Bank.'
        : 'This payment increases Cash/Bank and clears debt or creates an advance. It does not generate income again.'} {peopleEnabled ? "Manage corrections from People." : "Manage corrections in Accounts."}</p>}
      <TransactionReceiptAudit key={transaction.id} transaction={transaction} />
      <div className="sp-receipt-actions">
        {editable && !isVoided && onVoid && <span id="receipt-void-description" className="sr-only">Remove this entry from active cashbook; audit history is retained.</span>}
        <button type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print</button>
        {editable && !isVoided && onEdit && <button type="button" onClick={() => { onClose(); onEdit(transaction); }}>
          <Edit2 size={16} aria-hidden="true" />Edit</button>}
        {editable && !isVoided && onVoid && <button type="button" className="sp-receipt-actions__void"
          aria-describedby="receipt-void-description"
          onClick={() => { onClose(); onVoid(transaction); }}><Ban size={16} aria-hidden="true" />Void entry</button>}
        {editable && isVoided && onRestore && <button type="button" onClick={() => { onClose(); onRestore(transaction); }}>
          <RotateCcw size={16} aria-hidden="true" />Restore</button>}
        {creditSource && personId && onOpenCustomer && <button type="button" onClick={() => { onClose(); onOpenCustomer(personId); }}>{peopleEnabled?"Open person":"Open customer account"}</button>}
        <button type="button" className="sp-receipt-actions__close" onClick={onClose}>Close</button>
      </div>
    </div>
  </Modal>;
};
