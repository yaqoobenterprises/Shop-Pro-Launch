import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, CirclePlus, ArrowLeftRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { formatDisplayDate } from "../../lib/dates";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { canVoidExpense } from "../../lib/permissions";
import { getProfileDisplayName } from "../../lib/profileDisplay";
import { parseLocalizedMoneyInput } from "../../regional/moneyInput";
import { ledgerService } from "../../services/ledgerService";
import type { Transaction, TransactionDraft } from "../../types/ledger";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { TransactionDetailModal } from "../common/TransactionDetailModal";
import { CashbookRegister } from "./CashbookRegister";
import { CashbookDailyMetrics } from "./CashbookDailyMetrics";
import { CashbookCategoryLoop } from "./CashbookCategoryLoop";
import { Select } from "../common/Select";
import { DatePicker } from "../common/DatePicker";
import { useCashbookDay } from "./useCashbookDay";
import { isFeatureEnabled } from "../../config/features";
import "./cashbook-entry.css";

import { PartyQuickFields, usePartyQuickEntry, partyActionLabels, type PartyAction } from "./PartyQuickEntry";

const types = [
  { value: "income", label: "Income", Icon: ArrowDownLeft },
  { value: "expense", label: "Expense", Icon: ArrowUpRight },
  { value: "capital_in", label: "Capital", Icon: CirclePlus },
  { value: "liabilities", label: "Liabilities", Icon: ArrowLeftRight },
] as const;

type EntryTab = typeof types[number]["value"];
export type CashbookEntryType = Exclude<EntryTab, "liabilities"> | "withdrawal" | "asset_purchase";
type EntryMethod = "cash" | "credit" | "assetCash" | "assetCredit";
type FundsAction = "capital_in" | "withdrawal" | "transfer";
type RetainedDraft = { id: string; accountId: string; type?: TransactionDraft["type"] };

export function CashbookView() {
  const { user, isDemoMode } = useAuth();
  return <CashbookWorkspace key={user?.id + ":" + user?.organization_id + ":" + isDemoMode + ":" + user?.role} />;
}

function CashbookWorkspace() {
  const { user, isDemoMode } = useAuth();
  const canPostParty = !isDemoMode && ["OWNER", "MANAGER"].includes(user?.role || "");
  const accounting=isFeatureEnabled("accounting");
  const { setCurrentView, openCustomerCredit, newEntryRequestId, newEntryKind, personEntry } = useApp();
  const today = useBusinessDate();
  const [date, setDate] = useState(today);
  const previousToday = useRef(today);
  useEffect(() => { const old = previousToday.current; previousToday.current = today; setDate(value => value === old ? today : value); }, [today]);
  const [typeChoice, setTypeChoice] = useState<{ request: number; type: EntryTab }>();
  const tab = typeChoice?.request === newEntryRequestId && typeChoice ? typeChoice.type
    : personEntry ? personEntry.action === "SALE" ? "income" : personEntry.action === "BILL" ? "expense" : "liabilities"
      : newEntryRequestId ? newEntryKind || "income" : "income";
  const [method, setMethod] = useState<{ request: number; tab: EntryTab; value: EntryMethod }>();
  const [fundsAction,setFundsAction]=useState<FundsAction>("capital_in");
  const [destinationId,setDestinationId]=useState("");
  const [debtAction, setDebtAction] = useState<PartyAction>(personEntry?.action || "BORROW");
  const paymentMethod: EntryMethod = method?.request === newEntryRequestId && method?.tab === tab ? method.value :
    !typeChoice && personEntry && (tab==="income" || tab==="expense") ? "credit" : "cash";
  const creditMethod=paymentMethod==="credit" || paymentMethod==="assetCredit";
  const transfer=accounting && tab==="capital_in" && fundsAction==="transfer";
  const type: CashbookEntryType=tab==="liabilities" ? "income" : tab==="expense" && paymentMethod==="assetCash" ? "asset_purchase" :
    tab==="capital_in" && accounting && fundsAction==="withdrawal" ? "withdrawal" : tab;
  const partyAction: PartyAction | undefined = canPostParty ? tab === "liabilities" ? debtAction : creditMethod ? tab === "income" ? "SALE" : tab === "expense" ? "BILL" : undefined : undefined : undefined;
  const [amount, setAmount] = useState("");
  const [accountChoice, setAccountChoice] = useState("");
  const [categoryChoice, setCategoryChoice] = useState("");
  const [description, setDescription] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const noteInput = useRef<HTMLInputElement>(null);
  const [retained, setRetained] = useState<RetainedDraft>();
  const [postedDrafts, setPostedDrafts] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<Transaction | null>(null);
  const [lastPost, setLastPost] = useState<Transaction>();
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const amountInput = useRef<HTMLInputElement>(null);
  const { busy, run } = useSubmissionGuard();
  const day = useCashbookDay(date, today);
  const party = usePartyQuickEntry(canPostParty && user?.organization_id ? user.organization_id + ":" + user.id : "", partyAction, today, date, setDate, () => {
    setFeedback("Entry posted."); setLastPost(undefined); void day.loadDayData();
  },personEntry?.personId,paymentMethod==="assetCredit",accounting);
  const partyMode = Boolean(partyAction || party.pending || party.busy);
  const entryLocked = busy || Boolean(retained) || party.busy || party.pending;
  const accounts = day.accounts.filter(account => account.is_active);
  const account = accountChoice ? accounts.find(item => item.id === accountChoice)
    : accounts.find(item => item.is_default) || accounts[0];
  const categories = day.parserCategories.filter(category => category.kind === type);
  const hasCategory=type==="income" || type==="expense";
  const category = categories.find(item => item.id === categoryChoice);
  const frequency = new Map<string, number>();
  for (const tx of day.transactions) if (tx.status === "active" && tx.type === type && tx.category_id) frequency.set(tx.category_id, (frequency.get(tx.category_id) || 0) + 1);
  const shortcuts = [...categories].sort((a,b) => (frequency.get(b.id) || 0) - (frequency.get(a.id) || 0));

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
    if (partyMode) { if (!busy && !retained) { setFeedback(""); party.submit(); } return; }
    if (!retained && (day.metadataLoading || day.metadataError)) return;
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
          if(transfer) {
            if(!destinationId || destinationId===account.id) throw new Error("Choose a different receiving account.");
            const queued=await ledgerService.transferBetweenAccounts({
              fromAccountId:account.id,toAccountId:destinationId,amountPaisa:parsed.minor,businessDate:date,notes:description.trim(),
            });
            setFeedback(queued ? "Transfer saved on this device. Pending sync." : "Transfer posted.");
            void day.loadDayData();
            resetForm();
            return;
          }
          const label = category?.name || ENTRY_TYPE_LABELS[type];
          const note = description.trim();
          const created = await ledgerService.createTransactionDraft({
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
    <WorkspacePageHeader view="chat" description={<>Today · {formatDisplayDate(today)}</>}
      actions={accounting && isFeatureEnabled("chatQueries") ?
        <button type="button" className="button button-secondary" onClick={()=>setCurrentView("ai")}>LedgerMate</button> : undefined} />
    <CashbookDailyMetrics today={today} revision={day.transactions} refreshing={day.loading} />
    <div className="cashbook-ledger-grid">
      <section className="cashbook-form-panel" aria-labelledby="cashbook-new-entry">
        <form className="cashbook-direct-form" aria-label="New Cash Book entry" aria-busy={busy || party.busy} onSubmit={onSubmit}>
          <div className="cashbook-section-head">
            <h2 id="cashbook-new-entry">{accounting ? "Quick Entry" : "New entry"}</h2>
            {!partyMode && <button type="button" className="cashbook-note-toggle" disabled={busy || Boolean(retained)}
              aria-expanded={noteOpen} aria-controls="cashbook-note" onClick={() => {
                setNoteOpen(!noteOpen);
                if (!noteOpen) requestAnimationFrame(() => noteInput.current?.focus());
              }}>{noteOpen ? 'Hide note' : description ? 'Edit note' : 'Add a note'}</button>}
          </div>
          <fieldset disabled={entryLocked}>
            <legend className="sr-only">Entry type and account</legend>
            <div className="cashbook-entry-types" data-four-tabs={canPostParty} role="group" aria-label="Entry type">
              {types.filter(item => item.value !== "liabilities" || canPostParty).map(({ value, label, Icon }) => <button key={value} type="button" data-kind={value}
                aria-pressed={tab === value} onClick={() => { setTypeChoice({ request: newEntryRequestId, type: value }); setCategoryChoice(""); setMethod(undefined); setFundsAction("capital_in"); party.resetSelection(); setFeedback(""); setError(""); }}>
                <Icon size={16} aria-hidden="true" />{accounting && value==="capital_in" ? "Money moves" : accounting && value==="liabilities" ? "Payments & loans" : label}
              </button>)}
            </div>
            {canPostParty && (tab === "income" || tab === "expense") && !party.pending && <div className="cashbook-entry-fields">
              <div className="cashbook-field cashbook-category-field"><span>{accounting?"Payment type":"Account type"}</span><Select aria-label="Account type" className="cashbook-custom-control" value={paymentMethod} onChange={event => { setMethod({ request: newEntryRequestId, tab, value:event.target.value as EntryMethod }); setCategoryChoice(""); party.resetSelection(); setFeedback(""); setError(""); }}>
                <option value="cash">Cash / Bank</option><option value="credit">{accounting ? (tab==="income" ? "Credit sale" : "Credit purchase") : tab === "income" ? "Receivable (credit sale)" : "Payable (credit expense)"}</option>
                {accounting && tab==="expense" && <option value="assetCash">Asset purchase · paid in full</option>}
                {accounting && tab==="expense" && <option value="assetCredit">Asset purchase · on credit</option>}
              </Select></div>
            </div>}
            {accounting && canPostParty && tab==="capital_in" && !party.pending && <div className="cashbook-entry-fields">
              <div className="cashbook-field cashbook-category-field"><span>Money move</span><Select aria-label="Money move" className="cashbook-custom-control" value={fundsAction}
                onChange={event=>{setFundsAction(event.target.value as FundsAction);setFeedback("");setError("");}}>
                <option value="capital_in">Add owner capital</option><option value="withdrawal">Owner withdrawal</option><option value="transfer">Transfer between accounts</option>
              </Select></div>
            </div>}
            {canPostParty && tab === "liabilities" && !party.pending && <div className="cashbook-entry-fields"><div className="cashbook-field cashbook-category-field"><span>Entry type</span><Select aria-label="Liability entry type" className="cashbook-custom-control" value={debtAction} onChange={event => { setDebtAction(event.target.value as PartyAction); party.resetSelection(); setFeedback(""); }}>
              {(["BORROW", "PAY", "LEND", "RECEIVE"] as const).map(action => <option key={action} value={action}>{accounting && action==="PAY" ? "Make payment" : accounting && action==="RECEIVE" ? "Receive payment" : partyActionLabels[action]}</option>)}
            </Select></div></div>}
          </fieldset>
          {partyMode ? <>
            <PartyQuickFields action={partyAction} entry={party} disabled={busy || Boolean(retained)} />
            {feedback && <p className="cashbook-inline-status" role="status">{feedback}</p>}
          </> : <>
          <fieldset disabled={busy || Boolean(retained)}>
            <legend className="sr-only">Entry details</legend>
            <div className="cashbook-entry-fields">
              <label className="cashbook-amount-field"><span>Amount</span>
                <span className="cashbook-amount-input">
                  <input ref={amountInput} data-cashbook-field aria-label="Amount" inputMode="decimal" autoComplete="off"
                    value={amount} onChange={event => setAmount(event.target.value)} />
                </span>
              </label>
              <div className="cashbook-field"><span>{transfer?"From account":"Account"}</span><Select aria-label={transfer?"From account":"Account"} className="cashbook-custom-control" disabled={busy || Boolean(retained) || !accounts.length} value={account?.id || ""} onChange={event => setAccountChoice(event.target.value)}>
                {!account && <option value="">{day.metadataLoading ? "Loading accounts…" : accounts.length ? "Choose account" : "No active accounts"}</option>}
                {accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select></div>
              {transfer && <div className="cashbook-field"><span>To account</span><Select aria-label="To account" className="cashbook-custom-control"
                value={destinationId===account?.id ? "" : destinationId} onChange={event=>setDestinationId(event.target.value)}>
                <option value="">Choose account</option>{accounts.filter(item=>item.id!==account?.id).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
              </Select></div>}
              <div className="cashbook-field"><span>Date</span><DatePicker ariaLabel="Date" className="cashbook-custom-control" disabled={busy || Boolean(retained)} required max={today} value={date} onChange={setDate} /></div>
              {hasCategory && <div className="cashbook-field cashbook-category-field"><span>Category</span>
                <Select aria-label="Category" className="cashbook-custom-control" disabled={busy || Boolean(retained)} searchable={categories.length > 7} searchPlaceholder="Search categories…" value={category?.id || ""} onChange={event => setCategoryChoice(event.target.value)}>
                  <option value="">No category</option>
                  {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </div>}
              <label className="cashbook-note-field" id="cashbook-note" hidden={!noteOpen}>
                <span>Note <small>Optional</small></span><input ref={noteInput} aria-label="Description" data-cashbook-field value={description} maxLength={500}
                  placeholder={type === "capital_in" && !transfer ? "Owner contribution" : "Add a note"}
                  onChange={event => setDescription(event.target.value)} />
              </label>
            </div>
            {type === "capital_in" && !transfer ? <CashbookCategoryLoop key={type} label="Capital shortcuts"
              items={[{ id: "owner-contribution", name: "Owner contribution" }]}
              selected={description === "Owner contribution" ? "owner-contribution" : ""}
              disabled={busy || Boolean(retained)} onSelect={() => setDescription("Owner contribution")} />
              : shortcuts.length > 0 && <CashbookCategoryLoop key={type} label={type === "income" ? "Income category shortcuts" : "Expense category shortcuts"}
                items={shortcuts} selected={category?.id || ""} disabled={busy || Boolean(retained)} onSelect={setCategoryChoice} />}
          </fieldset>
          {day.metadataError && !accounts.length && <div className="cashbook-inline-error" role="alert">
            <span>Accounts could not load.</span><button type="button" onClick={() => void day.loadMetadata()}>Retry</button>
          </div>}
          {day.categoryError && accounts.length > 0 && hasCategory && <div className="cashbook-inline-error" role="status">
            <span>Categories unavailable.</span><button type="button" onClick={() => void day.loadMetadata()}>Retry categories</button>
          </div>}
          {!day.metadataLoading && !day.metadataError && !accounts.length &&
            <button type="button" className="cashbook-link" onClick={() => setCurrentView("accounts")}>Set up an account</button>}
          {error && <p className="cashbook-inline-error" role="alert">{error}</p>}
          {feedback && <div className="cashbook-inline-status" role="status"><span>{feedback}</span>
            {!isDemoMode && lastPost?.updated_at && canVoidExpense(user?.role) && <button type="button" disabled={busy} onClick={() => void run(async () => {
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
            <button type="submit" className="button button-primary" disabled={busy || (!retained && (day.metadataLoading || Boolean(day.metadataError) || !account ||
              (transfer && (!destinationId || destinationId===account.id))))}>
              <Check size={17} aria-hidden="true" />{busy ? "Working…" : retained ? "Retry posting" : "Post entry"}
            </button>
            {retained && !busy && <button type="button" className="cashbook-link" onClick={() => {
              resetForm(); setError(""); setFeedback("Draft retained in Activity.");
            }}>Leave as draft</button>}
          </div>
          </>}
        </form>
      </section>
      <CashbookRegister key={today} transactions={day.transactions} drafts={day.drafts.filter(draft => draft.id !== retained?.id && !postedDrafts.includes(draft.id))}
        accounts={accounts} busy={busy || party.busy || party.pending || day.loading || day.metadataLoading || Boolean(day.metadataError)} loading={day.loading} error={day.dayLoadError}
        onView={setReceipt} onEntries={() => setCurrentView("sales")} onRetry={() => void day.loadEntries()}
        onPost={(id, accountId) => void run(async () => {
          setError(""); setFeedback("");
          try { await postDraft({ id, accountId }); }
          catch (failure) { setError(failure instanceof Error ? failure.message : "Draft could not be posted."); }
        })} />
    </div>
    <TransactionDetailModal transaction={receipt} isOpen={Boolean(receipt)} onClose={() => setReceipt(null)} onOpenCustomer={openCustomerCredit} />
  </div>;
}
