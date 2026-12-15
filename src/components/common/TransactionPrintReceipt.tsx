import React from "react";
import { useBusinessIdentity } from "../../context/BusinessIdentityContext";
import { Transaction } from "../../types/ledger";
import { receiptAmount, receiptRecordedAt } from "../../lib/receiptPresentation";
import { formatBusinessDateTime } from "../../regional/format";

interface TransactionPrintReceiptProps {
  transaction: Transaction;
  typeLabel: string;
  isVoided: boolean;
  receiptDescription: string;
}

export const TransactionPrintReceipt: React.FC<TransactionPrintReceiptProps> = ({
  transaction,
  typeLabel,
  isVoided,
  receiptDescription,
}) => {
  const business=useBusinessIdentity();
  return <>

  <style>{`
    .transaction-receipt-print { display: none; }
    @media print {
      @page { margin: 12mm; background: #fff; }
      html:has(.transaction-receipt-print) { background: #fff !important; color-scheme: light !important; }
      body:has(.transaction-receipt-print) { overflow: visible !important; background: #fff !important; }
      body:has(.transaction-receipt-print) > :not(.sp-dialog-content) { display: none !important; }
      body:has(.transaction-receipt-print) .sp-dialog-content {
        display: block !important; position: static !important; transform: none !important;
        translate: none !important; opacity: 1 !important; margin: 0 !important;
        width: 100% !important; max-width: none !important; max-height: none !important;
        height: auto !important; overflow: visible !important; border: 0 !important;
        box-shadow: none !important; padding: 0 !important; animation: none !important;
        background: #fff !important;
      }
      body:has(.transaction-receipt-print) .sp-dialog-heading,
      body:has(.transaction-receipt-print) .sp-dialog-close,
      .sp-receipt > :not(.transaction-receipt-print) { display: none !important; }
      body:has(.transaction-receipt-print) .sp-dialog-body { overflow: visible !important; padding: 0 !important; }
      .sp-receipt { display: block !important; }
      body * { visibility: hidden !important; }
      .transaction-receipt-print,
      .transaction-receipt-print * { visibility: visible !important; }
      .transaction-receipt-print * { color: #111 !important; }
      .transaction-receipt-print {
        display: block !important;
        position: static !important;
        width: 100% !important;
        padding: 0 !important;
        box-sizing: border-box !important;
        background: #fff !important;
        color: #111 !important;
        overflow-wrap: anywhere;
        z-index: 999999 !important;
      }
      .transaction-receipt-print .receipt-rule {
        border-bottom: 1px dashed #bbb !important;
      }
      .transaction-receipt-print .receipt-rule > strong { min-width: 0; text-align: right; }
      .transaction-receipt-print .receipt-rule > span { flex: none; }
    }
  `}</style>
  <div className="transaction-receipt-print" aria-hidden="true">
    <div style={{ maxWidth: 640, margin: "0 auto", fontFamily: '"SP Manrope", sans-serif', fontSize: 13, lineHeight: 1.5 }}>
      <header style={{ textAlign: "center", paddingBottom: 16, marginBottom: 16, borderBottom: "2px solid #222" }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{business?.name || "Shop Pro"}</h1>
        {business?.address && <p style={{whiteSpace:"pre-wrap",margin:"4px 0"}}>{business.address}</p>}
        {(business?.phone||business?.email)&&<p style={{margin:"4px 0"}}>{[business.phone,business.email].filter(Boolean).join(" · ")}</p>}
        <p style={{ margin: "4px 0 0", fontSize: 14 }}>Entry receipt</p>
        <p style={{ margin: "4px 0 0", fontSize: 11 }}>Receipt ID: {transaction.id}</p>
      </header>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 20, marginBottom: 16 }}>
        <div style={{ minWidth: 0, flex: '1 1 240px' }}>
          <p style={{ margin: 0, fontSize: 11, color: "#555" }}>CATEGORY</p>
          <p style={{ margin: "2px 0 0", fontSize: 16, fontWeight: 700 }}>{transaction.category_name || typeLabel}</p>
          <p style={{ margin: "2px 0 0" }}>{typeLabel} · {isVoided ? "Voided" : "Active"}</p>
        </div>
        <div style={{ textAlign: "right", minWidth: 0, flex: '1 1 240px' }}>
          <p style={{ margin: 0, fontSize: 11, color: "#555" }}>AMOUNT</p>
          <p style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700 }}>{receiptAmount(transaction)}</p>
        </div>
      </div>
      <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb", display: "flex", justifyContent: "space-between", gap: 16 }}>
        <span>Date</span><strong>{transaction.business_date}</strong>
      </div>
      <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb", display: "flex", justifyContent: "space-between", gap: 16 }}>
        <span>Recorded at</span><strong>{receiptRecordedAt(transaction.device_entry_time)}</strong>
      </div>
      <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb", display: "flex", justifyContent: "space-between", gap: 16 }}>
        <span>Account</span><strong>{transaction.account_name || "Account name unavailable"}</strong>
      </div>
      <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb", display: "flex", justifyContent: "space-between", gap: 16 }}>
        <span>Recorded by</span><strong>{transaction.created_by_name || "Not recorded"}</strong>
      </div>
      <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb" }}>
        <p style={{ margin: 0, fontSize: 11, color: "#555" }}>DESCRIPTION</p>
        <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{receiptDescription}</p>
      </div>
      {transaction.note && (
        <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb" }}>
          <p style={{ margin: 0, fontSize: 11, color: "#555" }}>REMARKS / NOTES</p>
          <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{transaction.note}</p>
        </div>
      )}
      {isVoided && transaction.void_reason && (
        <div className="receipt-rule" style={{ padding: "10px 0", borderBottom: "1px dashed #bbb" }}>
          <strong>Void reason:</strong> {transaction.void_reason}
        </div>
      )}
      <footer style={{ marginTop: 24, paddingTop: 12, borderTop: "1px solid #bbb", fontSize: 10, color: "#555", overflowWrap: "anywhere" }}>
        <p style={{ margin: "2px 0" }}>Transaction ID: {transaction.id}</p>
        {transaction.created_at && <p style={{ margin: "2px 0" }}>Recorded: {formatBusinessDateTime(transaction.created_at)}</p>}
        {transaction.updated_at && <p style={{ margin: "2px 0" }}>Last updated: {formatBusinessDateTime(transaction.updated_at)}</p>}
        <p style={{ margin: "12px 0 0", textAlign: "center" }}>Thank you</p>
      </footer>
    </div>
  </div>
  </>;
};
