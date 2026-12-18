import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CirclePlus } from "lucide-react";
import { useI18n } from "../../i18n";
import { Select } from "../common/Select";
import { partyActionLabels, type PartyAction } from "./PartyQuickEntry";

const legacyTypes = [
  { value: "income", label: "Income", Icon: ArrowDownLeft },
  { value: "expense", label: "Expense", Icon: ArrowUpRight },
  { value: "capital_in", label: "Capital", Icon: CirclePlus },
  { value: "liabilities", label: "Liabilities", Icon: ArrowLeftRight },
] as const;
export type EntryTab = typeof legacyTypes[number]["value"];
export type EntryMethod = "cash" | "online" | "credit" | "assetCash" | "assetCredit";
export type FundsAction = "capital_in" | "withdrawal" | "transfer";

export function QuickEntryPicker({ tab, paymentMethod, canPostParty, chooseEntry }: {
  tab: EntryTab;
  paymentMethod: EntryMethod;
  canPostParty: boolean;
  chooseEntry: (tab: EntryTab, method?: EntryMethod, funds?: FundsAction) => void;
}) {
  const { t } = useI18n();
  const methods: ("cash" | "online" | "credit")[] = canPostParty ? ["cash", "online", "credit"] : ["cash", "online"];
  return <>
    <div className="cashbook-entry-types cashbook-entry-picker" role="group" aria-label={t("quick.entryType")}>
      <button type="button" aria-pressed={tab==="income"} onClick={()=>chooseEntry("income", paymentMethod)}><ArrowDownLeft size={17} aria-hidden="true"/>{t("quick.income")}</button>
      <button type="button" data-kind="expense" aria-pressed={tab==="expense"} onClick={()=>chooseEntry("expense", paymentMethod)}><ArrowUpRight size={17} aria-hidden="true"/>{t("quick.expense")}</button>
    </div>
    <div className="cashbook-entry-options" role="group" aria-label={t("quick.method")}>
      {methods.map(method => <button key={method} type="button" aria-pressed={paymentMethod===method}
        onClick={()=>chooseEntry(tab,method)}>{t(`quick.${method}`)}</button>)}
    </div>
  </>;
}

export function JournalEntryPicker({ tab, paymentMethod, fundsAction, debtAction, chooseEntry, onPayment }: {
  tab: EntryTab; paymentMethod: EntryMethod; fundsAction: FundsAction; debtAction: PartyAction;
  chooseEntry: (tab: EntryTab, method?: EntryMethod, funds?: FundsAction) => void;
  onPayment: (action: PartyAction) => void;
}) {
  const value = tab==="liabilities" ? debtAction : tab==="expense" ? paymentMethod : fundsAction;
  return <label className="cashbook-field"><span>Type</span>
    <Select aria-label="Journal entry type" className="cashbook-custom-control" value={value} onChange={event=>{
      const next=event.target.value;
      if(next==="assetCash" || next==="assetCredit") chooseEntry("expense",next);
      else if(next==="LEND" || next==="BORROW" || next==="RECEIVE" || next==="PAY") { chooseEntry("liabilities"); onPayment(next); }
      else chooseEntry("capital_in","cash",next as FundsAction);
    }}>
      <option value="RECEIVE">Receive payment</option>
      <option value="PAY">Make payment</option>
      <option value="capital_in">Capital</option>
      <option value="withdrawal">Withdrawal</option>
      <option value="transfer">Transfer</option>
      <option value="assetCash">Equipment</option>
      <option value="assetCredit">Equipment on credit</option>
      <option value="LEND">Lend</option>
      <option value="BORROW">Borrow</option>
    </Select>
  </label>;
}

export function LegacyEntryPicker({tab,canPostParty,pending,paymentMethod,debtAction,chooseEntry,onPayment}: {
  tab: EntryTab;
  canPostParty: boolean;
  pending: boolean;
  paymentMethod: EntryMethod;
  debtAction: PartyAction;
  chooseEntry: (tab: EntryTab, method?: EntryMethod) => void;
  onPayment: (action: PartyAction) => void;
}) {
  return <>
    <div className="cashbook-entry-types" data-four-tabs={canPostParty} role="group" aria-label="Entry type">
      {legacyTypes.filter(item=>item.value!=="liabilities" || canPostParty).map(({value,label,Icon})=>
        <button key={value} type="button" data-kind={value} aria-pressed={tab===value} onClick={()=>chooseEntry(value)}>
          <Icon size={16} aria-hidden="true"/>{label}
        </button>)}
    </div>
    {canPostParty && !pending && (tab==="income" || tab==="expense") && <div className="cashbook-entry-fields">
      <label className="cashbook-field cashbook-category-field"><span>Account type</span>
        <Select aria-label="Account type" className="cashbook-custom-control" value={paymentMethod}
          onChange={event=>chooseEntry(tab,event.target.value as EntryMethod)}>
          <option value="cash">Cash / Bank</option><option value="credit">{tab==="income" ? "Receivable (credit sale)" : "Payable (credit expense)"}</option>
        </Select>
      </label>
    </div>}
    {canPostParty && !pending && tab==="liabilities" && <div className="cashbook-entry-fields">
      <label className="cashbook-field cashbook-category-field"><span>Entry type</span>
        <Select aria-label="Liability entry type" className="cashbook-custom-control" value={debtAction}
          onChange={event=>onPayment(event.target.value as PartyAction)}>
          {(["BORROW","PAY","LEND","RECEIVE"] as const).map(action=><option key={action} value={action}>{partyActionLabels[action]}</option>)}
        </Select>
      </label>
    </div>}
  </>;
}
