import React, { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { receiptAmount, receiptRecordedAt, receiptTypeLabel } from "../../lib/receiptPresentation";
import { useI18n } from "../../i18n";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
interface VoidModalProps { transaction: Transaction | null; onConfirmVoid: (id: string, reason: string, currentUpdatedAt: string) => Promise<void>; onClose: () => void; returnFocusRef?: React.RefObject<HTMLElement | null> }
export const VoidModal: React.FC<VoidModalProps> = ({ transaction, onConfirmVoid, onClose, returnFocusRef }) => {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState('');
  const reasonInput = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const { busy, run } = useSubmissionGuard();
  useEffect(() => { if (error && !busy) feedback.current?.focus(); }, [error, busy]);
  if (!transaction) return null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) { setReasonError("Enter a reason for voiding this entry."); reasonInput.current?.focus(); return; }
    await run(async () => {
      setError(null);
      try { await onConfirmVoid(transaction.id, reason.trim(), transaction.updated_at); onClose(); }
      catch (err) { setError(err instanceof Error ? err.message : "Failed to void transaction. Check if it was modified concurrently."); }
    });
  };
  return <Modal isOpen isBusy={busy} onClose={() => { if (!busy) onClose(); }} returnFocusRef={returnFocusRef} title={t("chat.voidTransaction")} description="The entry stays in history. A reason is required." maxWidth="md">
    <form onSubmit={submit} className="entry-void-form space-y-5" aria-busy={busy}>
      <div className="rounded-md border border-border bg-muted p-4" aria-label="Entry to void"><span className="text-sm text-muted-foreground">{receiptTypeLabel(transaction)}</span><strong className="mt-1 block font-semibold">{receiptAmount(transaction)}</strong><p className="mt-2 text-sm">{transaction.raw_text || transaction.category_name || 'Description not recorded'}</p><p className="mt-2 text-xs text-muted-foreground">{transaction.account_name || 'Account name unavailable'} · {transaction.business_date || 'Date unavailable'}</p><p className="mt-1 text-xs text-muted-foreground">{receiptRecordedAt(transaction.device_entry_time)} · {transaction.created_by_name || 'Operator not recorded'}</p></div>
      <Input ref={reasonInput} label="Reason for voiding" required value={reason} disabled={busy} onChange={e => { setReason(e.target.value); setReasonError(''); }} placeholder="e.g. Incorrect amount" error={reasonError || undefined} />
      {error && <p ref={feedback} tabIndex={-1} role="alert" className="entry-void-error">{error}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" type="button" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="danger" type="submit" isLoading={busy} disabled={!reason.trim()}><Trash2 size={16} aria-hidden="true" />{busy ? 'Voiding…' : 'Void entry'}</Button></div>
    </form>
  </Modal>;
};
