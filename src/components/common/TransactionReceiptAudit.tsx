import React, { useRef, useState } from 'react';
import { Check, Copy, ShieldCheck } from 'lucide-react';
import type { Transaction } from '../../types/ledger';
import { receiptRecordedAt } from '../../lib/receiptPresentation';
import { useI18n } from '../../i18n';

export function TransactionReceiptAudit({ transaction }: { transaction: Transaction }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const copyInFlight = useRef(false);
  const [message, setMessage] = useState('');
  const copy = async (field: string, value: string) => {
    if (copyInFlight.current) return;
    copyInFlight.current = true;
    setCopying(true);
    setCopied(null);
    setMessage('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
      setCopied(field);
      setMessage(`${field} copied.`);
    } catch {
      setMessage('Could not copy. Select and copy the value.');
    } finally {
      copyInFlight.current = false;
      setCopying(false);
    }
  };
  return <details className="sp-receipt-audit">
    <summary><ShieldCheck size={16} aria-hidden="true" />Audit details</summary>
    <dl>
      {[
        { label: t('transaction.id'), name: 'Entry ID', value: transaction.id },
        { label: t('transaction.idempotency'), name: 'Posting key', value: transaction.idempotency_key },
      ].filter(row => row.value).map(row => <div key={row.name}>
        <dt>{row.label}</dt>
        <dd><span>{row.value}</span><button type="button" aria-label={`Copy ${row.name.toLowerCase()}`}
          aria-disabled={copying} onClick={() => void copy(row.name, row.value)}>
          {copied === row.name ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </button></dd>
      </div>)}
      {transaction.created_at && <div><dt>{t('transaction.createdAt')}</dt><dd>{receiptRecordedAt(transaction.created_at)}</dd></div>}
      {transaction.updated_at && <div><dt>{t('transaction.updatedAt')}</dt><dd>{receiptRecordedAt(transaction.updated_at)}</dd></div>}
    </dl>
    <p role="status">{message}</p>
  </details>;
}
