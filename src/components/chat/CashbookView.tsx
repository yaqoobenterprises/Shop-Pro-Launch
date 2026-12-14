import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, ChevronRight, CirclePlus, Package } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { canManageInventory, canVoidExpense } from "../../lib/permissions";
import { getProfileDisplayName } from "../../lib/profileDisplay";
import { getModuleRegion } from "../../regional";
import { parseLocalizedMoneyInput } from "../../regional/moneyInput";
import { ledgerService } from "../../services/ledgerService";
import type { Transaction, TransactionDraft } from "../../types/ledger";
import { inventoryEnabled } from "../../config/inventory";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { BusinessBillForm } from "../parties/BusinessBillForm";
import { CashbookRegister } from "./CashbookRegister";
import { useCashbookDay } from "./useCashbookDay";
import "./cashbook-entry.css";

const types = [
  { value: "income", label: "Other income", Icon: ArrowDownLeft },
  { value: "expense", label: "Expense", Icon: ArrowUpRight },
  { value: "withdrawal", label: "Withdrawal", Icon: ArrowUpRight },
  { value: "capital_in", label: "Capital", Icon: CirclePlus },
] as const;

export type CashbookEntryType = typeof types[number]["value"];
type RetainedDraft = { id: string; accountId: string; type?: TransactionDraft["type"] };

export function CashbookView() {
  const { user, organization, isDemoMode } = useAuth();
  const { setCurrentView, newEntryRequestId, newEntryKind, setInventoryEntryRequest } = useApp();
  const today = getKarachiBusinessDate();
  const [billOpen,setBillOpen]=useState(false);
  const [date, setDate] = useState(today);
  const [typeChoice, setTypeChoice] = useState<{ request: number; type: CashbookEntryType }>();
  const type = typeChoice?.request === newEntryRequestId && typeChoice ? typeChoice.type
    : newEntryRequestId ? newEntryKind || "income" : "income";
  const [amount, setAmount] = useState("");
  const [accountChoice, setAccountChoice] = useState(()=>localStorage.getItem(`shop-pro:last-account:${organization?.id}`)||"");
  const [categoryChoice, setCategoryChoice] = useState("");
  const [description, setDescription] = useState("");
  const [retained, setRetained] = useState<RetainedDraft>();
  const [postedDrafts, setPostedDrafts] = useState<string[]>([]);
  const [lastPost, setLastPost] = useState<Transaction>();
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const amountInput = useRef<HTMLInputElement>(null);
  const { busy, run } = useSubmissionGuard();
  const day = useCashbookDay(date);
  const accounts = day.accounts.filter(account => account.is_active);
  const account = accountChoice ? accounts.find(item => item.id === accountChoice)
    : accounts.find(item => item.type === "CASH") || accounts.find(item => item.is_default) || accounts[0];
  const categories = day.parserCategories.filter(category => category.kind === type && !/stock|purchase|printing|lamination|sale|stamp/i.test(category.name));
  const category = categories.find(item => item.id === categoryChoice);

  useEffect(() => {
    if (newEntryRequestId) amountInput.current?.focus();
  }, [newEntryRequestId]);

  function resetForm() {
    setAmount("");
    setDescription("");
    setRetained(undefined);
  }

  async function postDraft(draft: RetainedDraft) {
    const result = await ledgerService.postTransactionDraft(draft.id, draft.accountId);
    if (!result.isQueuedOffline) setPostedDrafts(current => [...current, draft.id]);
    setLastPost(result.isQueuedOffline ? undefined : result.transaction);
    setFeedback(result.isQueuedOffline ? "Saved on this device. Pending sync." : "Entry posted.");
    void day.loadDayData();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      setFeedback("");
      setError("");
      setLastPost(undefined);
      try {
        let draft = retained;
        if (!draft) {
          const parsed = parseLocalizedMoneyInput(amount);
          if (!parsed.isValid) {
            setError("Enter a valid amount greater than zero.");
            amountInput.current?.focus();
            return;
          }
          if (!account) throw new Error("Choose a payment account.");
          if (!date || date > today) throw new Error("Choose a valid entry date.");
          const label = category?.name || ENTRY_TYPE_LABELS[type];
          const note = description.trim();
          const created = await ledgerService.createTransactionDraft({
            ...(type==="income"?{entryOrigin:"other_income" as const}:{}),
            type, amountPaisa: parsed.minor, businessDate: date,
            categoryId: category?.id || null, categoryName: label,
            note: note || null, rawText: note || label,
            createdByName: getProfileDisplayName(user, "Shop owner"),
          }, user?.id || "");
          draft = { id: created.id, accountId: account.id, type };
          setRetained(draft);
        }
        await postDraft(draft);
        resetForm();
        // The field is disabled until the submission guard clears.
        requestAnimationFrame(() => amountInput.current?.focus());
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Entry could not be posted. Try again.");
        void day.loadEntries();
      }
    });
  }

  return <div className="sp-workspace-page cashbook-page">
    <WorkspacePageHeader view="chat" description={formatDisplayDate(date)} actions={<button className="button button-secondary" onClick={()=>setBillOpen(true)}>Unpaid / partial bill</button>} />
    {billOpen && <BusinessBillForm onClose={()=>setBillOpen(false)}/>}
    <div className="cashbook-ledger-grid">
      <section className="cashbook-form-panel" aria-labelledby="cashbook-new-entry">
        <div className="cashbook-section-head">
          <h2 id="cashbook-new-entry">New entry</h2>
          {organization?.name && <span className="cashbook-shop" title={organization.name}>{organization.name}</span>}
        </div>
        <form className="cashbook-direct-form" aria-label="New Cash Book entry" aria-busy={busy} onSubmit={onSubmit}>
          <fieldset disabled={busy || Boolean(retained)}>
            <legend className="sr-only">Entry details</legend>
            <div className="cashbook-entry-types" role="group" aria-label="Entry type">
              {types.map(({ value, label, Icon }) => <button key={value} type="button" data-kind={value}
                aria-pressed={(retained?.type || type) === value} onClick={() => { setTypeChoice({ request: newEntryRequestId, type: value }); setCategoryChoice(""); }}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>)}
            </div>
            {inventoryEnabled && !isDemoMode && canManageInventory(user?.role) && (type === "income" || type === "expense") && !retained &&
              <button type="button" className="cashbook-stock-link" disabled={busy} onClick={() => {
                setInventoryEntryRequest({ kind: type === "income" ? "sale" : "purchase", date, accountId: account?.id });
                setCurrentView("inventory");
              }}>
                <Package size={16} aria-hidden="true" />
                <span>{type === "income" ? "Record item or service sale" : "Record stock purchase"}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>}
            <div className="cashbook-entry-fields">
              <label className="cashbook-amount-field"><span>Amount</span>
                <span className="cashbook-amount-input"><span aria-hidden="true">{getModuleRegion().currency}</span>
                  <input ref={amountInput} data-cashbook-field aria-label="Amount" inputMode="decimal" autoComplete="off" placeholder="0.00"
                    value={amount} onChange={event => setAmount(event.target.value)} />
                </span>
              </label>
              <label><span>Account</span><select value={account?.id || ""} onChange={event => {setAccountChoice(event.target.value);localStorage.setItem(`shop-pro:last-account:${organization?.id}`,event.target.value);}}>
                {!account && <option value="">{day.metadataLoading ? "Loading accounts…" : accounts.length ? "Choose account" : "No active accounts"}</option>}
                {accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></label>
              <label><span>Date</span><input data-cashbook-field type="date" required max={today} value={date} onChange={event => {
                if (event.target.value) setDate(event.target.value);
              }} /></label>
              {(type === "income"||type === "expense") && <label><span>Category <small>Optional</small></span>
                <select value={category?.id || ""} onChange={event => setCategoryChoice(event.target.value)}>
                  <option value="">No category</option>
                  {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>}
              <label className={type === "capital_in" ? "cashbook-capital-description" : ""}>
                <span>Description <small>Optional</small></span><input data-cashbook-field value={description} maxLength={500}
                  placeholder={type === "capital_in" ? "Owner contribution" : "Add a note"}
                  onChange={event => setDescription(event.target.value)} />
              </label>
            </div>
          </fieldset>
          {day.metadataError && !accounts.length && <div className="cashbook-inline-error" role="alert">
            <span>Accounts could not load.</span><button type="button" onClick={() => void day.loadMetadata()}>Retry</button>
          </div>}
          {day.categoryError && accounts.length > 0 && type !== "capital_in" && <div className="cashbook-inline-error" role="status">
            <span>Categories unavailable.</span><button type="button" onClick={() => void day.loadMetadata()}>Retry categories</button>
          </div>}
          {!day.metadataLoading && !day.metadataError && !accounts.length &&
            <button type="button" className="cashbook-link" onClick={() => setCurrentView("accounts")}>Set up an account</button>}
          {error && <p className="cashbook-inline-error" role="alert">{error}</p>}
          {feedback && <div className="cashbook-inline-status" role="status"><span>{feedback}</span>
            {lastPost?.updated_at && canVoidExpense(user?.role) && <button type="button" disabled={busy} onClick={() => void run(async () => {
              try {
                await ledgerService.voidTransaction(lastPost.id, "Immediate undo from Cashbook", lastPost.updated_at);
                setFeedback("Entry undone.");
                setLastPost(undefined);
                void day.loadDayData();
              } catch {
                setError("Undo could not be verified. Open Entries to check the record.");
                setLastPost(undefined);
              }
            })}>Undo</button>}
          </div>}
          <div className="cashbook-submit">
            <button type="submit" className="button button-primary" disabled={busy || (!retained && !account)}>
              <Check size={17} aria-hidden="true" />{busy ? "Working…" : retained ? "Retry posting" : "Post entry"}
            </button>
            {retained && !busy && <button type="button" className="cashbook-link" onClick={() => {
              resetForm(); setError(""); setFeedback("Draft retained in Activity.");
            }}>Leave as draft</button>}
          </div>
        </form>
      </section>
      <div className="cashbook-read-column">
      <CashbookRegister transactions={[]} drafts={day.drafts.filter(draft => draft.id !== retained?.id && !postedDrafts.includes(draft.id))}
        accounts={accounts} busy={busy} loading={day.loading} error={day.dayLoadError}
        onEntries={() => setCurrentView("sales")} onRetry={() => void day.loadEntries()}
        onPost={(id, accountId) => void run(async () => {
          setError(""); setFeedback("");
          try { await postDraft({ id, accountId }); }
          catch (failure) { setError(failure instanceof Error ? failure.message : "Draft could not be posted."); }
        })} />

      </div>
    </div>
  </div>;
}
