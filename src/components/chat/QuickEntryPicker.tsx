import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CirclePlus, Ellipsis, HandCoins, UsersRound } from "lucide-react";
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
export type EntryMethod = "cash" | "credit" | "assetCash" | "assetCredit";
export type FundsAction = "capital_in" | "withdrawal" | "transfer";

export function QuickEntryPicker({ entryGroup, tab, paymentMethod, fundsAction, debtAction, pending, chooseEntry, onPayment }: {
  entryGroup: "income" | "expense" | "credit" | "payments" | "other";
  tab: EntryTab;
  paymentMethod: EntryMethod;
  fundsAction: FundsAction;
  debtAction: PartyAction;
  pending: boolean;
  chooseEntry: (tab: EntryTab, method?: EntryMethod, funds?: FundsAction) => void;
  onPayment: (action: PartyAction) => void;
}) {
  const { t } = useI18n();
  return <>
  <div className="cashbook-entry-types cashbook-entry-picker" role="group" aria-label={t("quick.entryType")}>
    <button type="button" aria-pressed={entryGroup==="income"} onClick={()=>chooseEntry("income")}><ArrowDownLeft size={17} aria-hidden="true"/>{t("quick.income")}</button>
    <button type="button" aria-pressed={entryGroup==="expense"} onClick={()=>chooseEntry("expense")}><ArrowUpRight size={17} aria-hidden="true"/>{t("quick.expense")}</button>
    <button type="button" aria-pressed={entryGroup==="credit"} onClick={()=>chooseEntry("income","credit")}><UsersRound size={17} aria-hidden="true"/>{t("quick.credit")}</button>
    <button type="button" aria-pressed={entryGroup==="payments"} onClick={()=>{chooseEntry("liabilities");onPayment("RECEIVE");}}><HandCoins size={17} aria-hidden="true"/>{t("quick.payments")}</button>
    <button type="button" aria-pressed={entryGroup==="other"} onClick={()=>chooseEntry("capital_in")}><Ellipsis size={17} aria-hidden="true"/>{t("quick.other")}</button>
  </div>
  {!pending && entryGroup==="credit" && <div className="cashbook-entry-options" role="group" aria-label="Credit entry">
    <button type="button" aria-pressed={tab==="income"} onClick={()=>chooseEntry("income","credit")}>Credit sale</button>
    <button type="button" aria-pressed={tab==="expense"} onClick={()=>chooseEntry("expense","credit")}>Credit purchase</button>
  </div>}
  {!pending && entryGroup==="payments" && <div className="cashbook-entry-options" role="group" aria-label="Payment or loan">
    {([["RECEIVE","Receive payment"],["PAY","Make payment"],["LEND","Lend cash"],["BORROW","Borrow cash"]] as const).map(([action,label])=>
      <button key={action} type="button" aria-pressed={debtAction===action} onClick={()=>onPayment(action)}>{label}</button>)}
  </div>}
  {!pending && entryGroup==="other" && <div className="cashbook-entry-fields">
    <label className="cashbook-field cashbook-category-field"><span>Other entry type</span>
      <Select aria-label="Other entry type" className="cashbook-custom-control" value={tab==="expense" ? paymentMethod : fundsAction} onChange={event=>{
        const value=event.target.value;
        if(value==="assetCash" || value==="assetCredit") chooseEntry("expense",value);
        else chooseEntry("capital_in","cash",value as FundsAction);
      }}>
        <option value="capital_in">Add owner capital</option>
        <option value="withdrawal">Owner withdrawal</option>
        <option value="transfer">Transfer between accounts</option>
        <option value="assetCash">Equipment purchase, paid in full</option>
        <option value="assetCredit">Equipment purchase on credit</option>
      </Select>
    </label>
  </div>}
  </>;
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
