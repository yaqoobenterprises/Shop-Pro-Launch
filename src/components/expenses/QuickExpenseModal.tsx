import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, LoaderCircle, ReceiptText, RefreshCw } from 'lucide-react';
import { useSubmissionGuard } from '../../hooks/useSubmissionGuard';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { ledgerService } from '../../services/ledgerService';
import { formatPaisa, parseInputToPaisa } from '../../lib/money';
import { formatDisplayDate, getKarachiBusinessDate } from '../../lib/dates';
import { getProfileDisplayName } from '../../lib/profileDisplay';
import { useI18n } from '../../i18n';
import { Modal } from '../common/Modal';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { DatePicker } from '../common/DatePicker';
import { Button } from '../common/Button';
import { useExpenseOptions } from './useExpenseOptions';

const emptyExpense = () => ({ amount: '', description: '', categoryId: '', accountId: '', reference: '', notes: '', date: getKarachiBusinessDate() });

export const QuickExpenseModal: React.FC = () => {
  const { t } = useI18n();
  const { organization, user } = useAuth();
  const { isQuickExpenseOpen, setIsQuickExpenseOpen, refreshData, showToast } = useApp();
  const options = useExpenseOptions(isQuickExpenseOpen, organization.id);
  const [form, setForm] = useState(emptyExpense);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [amountError, setAmountError] = useState('');
  const [descriptionError, setDescriptionError] = useState('');
  const [postingError, setPostingError] = useState('');
  const amountInput = useRef<HTMLInputElement>(null);
  const descriptionInput = useRef<HTMLInputElement>(null);
  const postingFeedback = useRef<HTMLDivElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const requestedRetry = useRef(false);
  const { busy, run } = useSubmissionGuard();

  useEffect(() => {
    if (!isQuickExpenseOpen) return;
    setForm(emptyExpense());
    setDraftId(null);
    setAmountError('');
    setDescriptionError('');
    setPostingError('');
    requestedRetry.current = false;
  }, [isQuickExpenseOpen, organization.id]);

  useEffect(() => {
    if (!isQuickExpenseOpen || options.loading || options.error) return;
    setForm(current => ({
      ...current,
      categoryId: options.categories.some(category => category.id === current.categoryId)
        ? current.categoryId : options.categories[0]?.id || '',
      accountId: options.accounts.some(account => account.id === current.accountId)
        ? current.accountId : (options.accounts.find(account => account.is_default) || options.accounts[0])?.id || '',
    }));
  }, [isQuickExpenseOpen, options.loading, options.error, options.categories, options.accounts]);

  useEffect(() => {
    if (!isQuickExpenseOpen || options.loading || !requestedRetry.current) return;
    requestedRetry.current = false;
    const dialog = amountInput.current?.closest('[role="dialog"]');
    if (document.activeElement === document.body || document.activeElement === dialog) {
      (options.error ? retryButton.current : amountInput.current)?.focus();
    }
  }, [isQuickExpenseOpen, options.loading, options.error]);

  useEffect(() => {
    if (!busy && postingError) postingFeedback.current?.focus();
  }, [busy, postingError]);

  if (!isQuickExpenseOpen) return null;
  const change = (field: keyof typeof form, value: string) => setForm(current => ({ ...current, [field]: value }));
  const category = options.categories.find(item => item.id === form.categoryId);
  const account = options.accounts.find(item => item.id === form.accountId);
  const parsed = parseInputToPaisa(form.amount);
  const locked = busy || Boolean(draftId);
  const unavailable = options.loading || Boolean(options.error) || !category || !account;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || unavailable) return;
    setAmountError('');
    setDescriptionError('');
    setPostingError('');
    if (!parsed.isValid) {
      setAmountError('Enter a positive amount with up to two decimal places.');
      amountInput.current?.focus();
      return;
    }
    if (!form.description.trim()) {
      setDescriptionError('Describe what this expense was for.');
      descriptionInput.current?.focus();
      return;
    }
    if (!user) {
      setPostingError('Your session is unavailable. Close this form and sign in again.');
      return;
    }
    await run(async () => {
      try {
        let postingDraftId = draftId;
        if (!postingDraftId) {
          const draft = await ledgerService.createTransactionDraft({
            type: 'expense', categoryId: category.id, categoryName: category.name,
            amountPaisa: parsed.paisa, businessDate: form.date, rawText: form.description.trim(),
            note: [form.reference.trim() ? `Receipt: ${form.reference.trim()}` : '', form.notes.trim()].filter(Boolean).join('\n') || null,
            createdByName: getProfileDisplayName(user),
          }, user.id);
          postingDraftId = draft.id;
          setDraftId(draft.id);
        }
        const result = await ledgerService.postTransactionDraft(postingDraftId, account.id);
        showToast(result.isQueuedOffline ? 'warning' : 'success',
          result.isQueuedOffline ? 'Expense pending' : 'Expense posted',
          result.isQueuedOffline ? 'Retained on this device. It will post when connected.'
            : `${formatPaisa(parsed.paisa)} paid from ${account.name}`);
        setIsQuickExpenseOpen(false);
        refreshData();
      } catch (error) {
        setPostingError(error instanceof Error ? error.message : 'Could not post this expense. Try again.');
      }
    });
  };

  return <Modal isOpen isBusy={busy} onClose={() => setIsQuickExpenseOpen(false)}
    title="New expense" description="Amount, purpose and payment account." maxWidth="lg">
    <form onSubmit={submit} className="expense-entry" aria-label="New expense" aria-busy={busy}>
      {options.loading && <p className="expense-entry__status" role="status"><LoaderCircle size={16} aria-hidden="true" />Loading categories and accounts…</p>}
      {options.error && <div className="expense-entry__error" role="alert"><p>{options.error}</p>
        <Button ref={retryButton} type="button" variant="outline" onClick={() => { requestedRetry.current = true; options.retry(); }}><RefreshCw size={16} aria-hidden="true" />Retry loading</Button></div>}
      {!options.loading && !options.error && !options.categories.length && <p className="expense-entry__notice" role="status">No expense categories are configured for this shop yet. Add one in Settings → Categories.</p>}
      {!options.loading && !options.error && !options.accounts.length && <p className="expense-entry__notice" role="status">Add an active payment account in Accounts before recording an expense.</p>}
      {draftId && !busy && <p className="expense-entry__notice" role="status">Pending on this device. Retry posting with the same details, or find this expense in Cashbook.</p>}
      <fieldset disabled={locked} className="expense-entry__fields">
        <div className="expense-entry__amount">
          <span className="expense-entry__mark" aria-hidden="true"><ReceiptText size={26} /><ArrowUpRight size={16} /></span>
          <Input ref={amountInput} label={`Amount (${organization.currency_symbol})`} type="text" inputMode="decimal"
            required placeholder="0.00" autoComplete="off" value={form.amount} error={amountError}
            onChange={event => { change('amount', event.target.value); setAmountError(''); }} />
        </div>
        <Input ref={descriptionInput} label="Description" required placeholder="Courier, supplies, shop rent…"
          value={form.description} error={descriptionError} onChange={event => { change('description', event.target.value); setDescriptionError(''); }} />
        <div className="expense-entry__routing">
          <label><span>{t('expenses.category')}</span><Select required value={form.categoryId}
            disabled={locked || options.loading || !options.categories.length} onChange={event => change('categoryId', event.target.value)}>
            <option value="">{options.loading ? 'Loading categories…' : 'Choose category'}</option>
            {options.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></label>
          <label><span>{t('expenses.paidFrom')}</span><Select required value={form.accountId}
            disabled={locked || options.loading || !options.accounts.length} onChange={event => change('accountId', event.target.value)}>
            <option value="">{options.loading ? 'Loading accounts…' : 'Choose account'}</option>
            {options.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></label>
        </div>
        <label className="expense-entry__date"><span>Expense date</span><DatePicker value={form.date}
          onChange={value => change('date', value)} ariaLabel="Expense date" required disabled={locked} /></label>
        <details className="expense-entry__extras">
          <summary><ReceiptText size={16} aria-hidden="true" /><span>Receipt & notes</span>
            {(form.reference || form.notes) && <small>Added</small>}<ChevronDown size={16} aria-hidden="true" /></summary>
          <div><Input label="Receipt reference (optional)" placeholder="INV-12345" value={form.reference} onChange={event => change('reference', event.target.value)} />
            <Input label="Notes / payee (optional)" placeholder="Supplier or extra details" value={form.notes} onChange={event => change('notes', event.target.value)} /></div>
        </details>
      </fieldset>
      <section className="expense-entry__preview" aria-label="Expense preview">
        <div><span>Money out</span><strong>{parsed.isValid ? `−${formatPaisa(parsed.paisa)}` : 'Enter an amount'}</strong></div>
        <p>Paid from <strong>{account?.name || 'Choose an account'}</strong></p>
        <small>{category?.name || 'Choose a category'} · {formatDisplayDate(form.date)}</small>
      </section>
      {postingError && <div ref={postingFeedback} tabIndex={-1} className="expense-entry__error" role="alert"><strong>{draftId ? 'Posting not confirmed' : 'Expense not posted'}</strong><p>{postingError}</p></div>}
      <footer className="expense-entry__actions">
        <p>{busy ? 'Posting expense…' : 'Offline entries stay pending until posted.'}</p>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setIsQuickExpenseOpen(false)}>Cancel</Button>
        <Button type="submit" isLoading={busy} disabled={unavailable}>
          {!busy && <Check size={16} aria-hidden="true" />}<span>{busy ? t('expenses.posting') : draftId ? t('expenses.retry') : t('expenses.post')}</span>
        </Button>
      </footer>
    </form>
  </Modal>;
};
