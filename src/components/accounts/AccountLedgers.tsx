import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Download, Printer, Search } from "lucide-react";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readAccountCatalog, readAccountLedger, ledgerAmount, type LedgerAccountCode, type AccountLedgerPage, type AccountLedgerQuery } from "../../services/accountLedgerService";
import { formatDisplayDate } from "../../lib/dates";
import { exportToCSV } from "../../lib/utils";
import { useApp } from "../../context/AppContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import "../credit/customer-credit.css";
import "./account-ledgers.css";

const accountGroups = [
  ["Asset", "Assets"], ["Liability", "Liabilities"], ["Equity", "Equity"],
  ["Income", "Revenue"], ["Expense", "Expenses"], ["Review", "Review"],
] as const;

export function AccountLedgers({ initialNumber = "", initialSourceId, organizationId,embedded=false }: { initialNumber?: string; initialSourceId?: string; organizationId: string; embedded?:boolean }) {
  const {startPersonEntry}=useApp();
  const today=useBusinessDate();
  const [search,setSearch]=useState("");
  const [term,setTerm]=useState("");
  const [catalog,setCatalog]=useState<LedgerAccountCode[]>([]);
  const [moreAccounts,setMoreAccounts]=useState(false);
  const [accountNumber,setAccountNumber]=useState(initialNumber);
  const [showChart,setShowChart]=useState(!initialNumber && !initialSourceId);
  const [group,setGroup]=useState<string>("");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState(today);
  const [page,setPage]=useState<AccountLedgerPage>();
  const [generated,setGenerated]=useState<AccountLedgerQuery>();
  const [loading,setLoading]=useState(false);
  const [catalogLoading,setCatalogLoading]=useState(true);
  const [error,setError]=useState("");
  const [catalogError,setCatalogError]=useState("");
  const request=useRef(0),catalogRequest=useRef(0);
  const [exporting,setExporting]=useState(false);
  const [rowSearch,setRowSearch]=useState("");
  const [exportError,setExportError]=useState("");
  const loadCatalog=useCallback(async () => {
    const token=++catalogRequest.current;
    setCatalogLoading(true);setCatalogError("");
    try {
      const result=await readAccountCatalog(term);
      if(token===catalogRequest.current){setCatalog(result.accounts);setMoreAccounts(result.hasMore);}
    } catch (failure) {
      if(token===catalogRequest.current){setCatalog([]);setCatalogError(failure instanceof Error?failure.message:"Account codes are unavailable.");}
    } finally {if(token===catalogRequest.current)setCatalogLoading(false);}
  },[term]);
  const cancelCatalog=useCallback(()=>{catalogRequest.current++;},[]);
  useEffect(()=>{void loadCatalog();return cancelCatalog;},[loadCatalog,cancelCatalog]);
  const generate=useCallback(async (query:AccountLedgerQuery,previous?:AccountLedgerPage) => {
    const token=++request.current;
    setLoading(true);setError("");
    if(!previous){setPage(undefined);setGenerated(query);setExporting(false);setExportError("");}
    try {
      const result=await readAccountLedger(query,previous);
      if(token===request.current)setPage(result);
    } catch(failure) {
      if(token===request.current){setPage(undefined);setError(failure instanceof Error?failure.message:"Ledger unavailable.");}
    } finally {if(token===request.current)setLoading(false);}
  },[]);
  useEffect(()=>()=>{request.current++;},[]);
  useEffect(()=>{
    let active=true;
    const token=request.current;
    if(initialNumber)void generate({accountNumber:initialNumber,from:"",to:today});
    else if(initialSourceId) {
      void readAccountCatalog(initialSourceId).then(result=>{
        if(!active||token!==request.current)return;
        const target=result.accounts.find(item=>item.sourceId===initialSourceId);
        if(!target){setError("The account code could not be found.");return;}
        setAccountNumber(target.accountNumber);void generate({accountNumber:target.accountNumber,from:"",to:today});
      }).catch(failure=>{if(active&&token===request.current)setError(failure instanceof Error?failure.message:"The account code is unavailable.");});
    }
    return()=>{active=false;};
  },[initialNumber,initialSourceId,generate,today]);
  const refresh=useCallback(async()=>{
    await Promise.all([loadCatalog(),generated ? generate(generated) : Promise.resolve()]);
  },[loadCatalog,generate,generated]);
  useLedgerRefresh(refresh,organizationId);
  const clearSelection=()=>{request.current++;setPage(undefined);setGenerated(undefined);setLoading(false);setError("");setExporting(false);setExportError("");setRowSearch("");};
  const select=(number:string)=>{setAccountNumber(number);clearSelection();};
  const selected=page?.account || catalog.find(a=>a.accountNumber===accountNumber);
  const openAccount=(number:string)=>{
    select(number);
    setShowChart(false);
    setFrom("");
    setTo(today);
    void generate({accountNumber:number,from:"",to:today});
  };
  const complete=async (mode:"csv"|"print"|"search")=>{
    if(!page || !generated || exporting) return;
    const token=request.current;
    setExporting(true);setExportError("");
    try {
      let completePage=page;
      while(completePage.hasMore) {
        completePage=await readAccountLedger(generated,completePage);
        if(token!==request.current) return;
      }
      if(mode==="csv") {
        exportToCSV("Shop-Pro-Ledger-"+completePage.account.accountNumber,
          ["Date","Description","Reference","Debit account","Credit account","Debit (minor units)","Credit (minor units)","Balance (minor units)"],
          completePage.rows.map(row=>[row.date,row.description,row.sourceId,row.debitNumber,row.creditNumber,row.debitMinor,row.creditMinor,row.balanceMinor]),
          completePage.to);
      } else {
        setPage(completePage);
        if(mode==="print") {
          setRowSearch("");
          requestAnimationFrame(()=>requestAnimationFrame(()=>{if(token===request.current)window.print();}));
        }
      }
    } catch(failure) {
      if(token===request.current) setExportError(failure instanceof Error ? failure.message : "The ledger could not be prepared.");
    } finally { if(token===request.current) setExporting(false); }
  };
  const dates=<>
    <Input type="date" label="From (optional)" value={from} max={to||today} onChange={event=>{setFrom(event.target.value);if(!embedded)clearSelection();}} />
    <Input type="date" label="To" value={to} required max={today} onChange={event=>{setTo(event.target.value);if(!embedded)clearSelection();}} />
    <Button type="submit" disabled={!accountNumber||loading||(catalogLoading&&!embedded)}>{embedded?"Apply dates":"Generate ledger"}</Button>
  </>;
  function applyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!accountNumber||!to||(from&&from>to)||to>today){setError("Choose an account code and valid dates.");return;}
    void generate({accountNumber,from,to});
  }
  const ledgerTools=embedded && page && <div className="ledger-result-tools">
    <details className="ledger-filter-panel">
      <summary><Search size={16} aria-hidden="true"/>Search & dates</summary>
      <form className="ledger-generation ledger-period" onSubmit={applyDates}>{dates}</form>
      <Input label="Search ledger entries" type="search" value={rowSearch} maxLength={100} disabled={exporting} onChange={event=>setRowSearch(event.target.value)}/>
      {page.hasMore && rowSearch && <Button type="button" variant="secondary" disabled={exporting} onClick={()=>void complete("search")}>Search all entries</Button>}
    </details>
    <div className="ledger-output-actions">
      <Button type="button" variant="secondary" disabled={exporting || loading} onClick={()=>void complete("csv")}><Download size={16} aria-hidden="true"/>Export CSV</Button>
      <Button type="button" variant="secondary" disabled={exporting || loading} onClick={()=>void complete("print")}><Printer size={16} aria-hidden="true"/>Print</Button>
    </div>
    {exporting && <span role="status">Verifying all ledger entries…</span>}
  </div>;
  const partyAccount=page?.account;
  const partyAccountId=partyAccount?.sourceId;
  const settlement=partyAccount?.scope==="receivable" ? "RECEIVE" : partyAccount?.scope==="payable" ? "PAY" : undefined;
  return <div className="sp-workspace-page credit-workspace simple-ledger">
    {embedded ? <EmbeddedLedgerHeader /> : <WorkspacePageHeader view="ledgers" description="Account codes and double-entry ledgers." />}
    {embedded && !showChart && <button type="button" className="account-back-link" onClick={()=>{select("");setShowChart(true);}}>
      <ArrowLeft size={17} aria-hidden="true"/>Back to chart
    </button>}
    {(!embedded || showChart) && <form className="ledger-search-form" onSubmit={event=>{event.preventDefault();if(term===search.trim())void loadCatalog();else setTerm(search.trim());}}>
      <Input label="Find account by name or code" leftIcon={<Search size={17} aria-hidden="true"/>} type="search" value={search} maxLength={100} onChange={event=>setSearch(event.target.value)} />
      <Button type="submit" variant="secondary" disabled={catalogLoading}>Search</Button>
    </form>}
    {catalogError && (!embedded || showChart) && <p className="credit-error" role="alert">{catalogError} <button type="button" onClick={()=>void loadCatalog()}>Retry</button></p>}
    {embedded && showChart && <section className="account-chart" aria-labelledby="account-chart-title">
      <div className="account-chart-heading">
        <h2 id="account-chart-title">Chart of accounts</h2>
        <div className="account-filter" role="group" aria-label="Account group">
          <button type="button" aria-pressed={!group} onClick={()=>setGroup("")}>All accounts</button>
          {accountGroups.map(([kind,label])=><button key={kind} type="button" aria-pressed={group===kind} onClick={()=>setGroup(kind)}>{label}</button>)}
        </div>
      </div>
      {accountGroups.filter(([kind])=>!group || kind===group).map(([kind,label])=>{
        const accounts=catalog.filter(account=>account.kind===kind);
        return accounts.length>0 && <section className="account-chart-group" key={kind}>
          <h3>{label}</h3>
          <ul>{accounts.map(account=><li key={account.accountNumber}>
            <button type="button" onClick={()=>openAccount(account.accountNumber)}>
              <span className="account-chart-code">{account.accountNumber}</span>
              <span>{account.name}{!account.active && <small>Archived</small>}</span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>
          </li>)}</ul>
        </section>;
      })}
      {!catalogLoading && !catalogError && !catalog.some(account=>!group || account.kind===group) && <p className="account-chart-empty">No accounts match.</p>}
    </section>}
    {(!embedded || (!showChart && Boolean(accountNumber) && !page && !loading)) &&
      <form className={embedded?"ledger-generation ledger-period":"ledger-generation"} onSubmit={applyDates}>
      {!embedded && <label className="credit-field ledger-account-select">Account code
        <select aria-label="Account code" value={accountNumber} required onChange={event=>select(event.target.value)}>
          <option value="">Choose an account</option>
          {accountNumber&&!selected&&<option value={accountNumber}>{accountNumber}</option>}
          {catalog.map(a=><option key={a.accountNumber} value={a.accountNumber}>{a.accountNumber} · {a.name}{!a.active?" (Archived)":""}</option>)}
        </select>
      </label>}
      {dates}
    </form>}
    {catalogLoading && (!embedded || showChart) && <p role="status">Loading account codes…</p>}
    {moreAccounts && (!embedded || showChart) && <p className="credit-help">More accounts match. Search by account code or name.</p>}
    {loading && <p role="status">Verifying ledger…</p>}
    {error && <p className="credit-error" role="alert">{error}</p>}
    {exportError && <p className="credit-error" role="alert">{exportError}</p>}
    {page && <LedgerResult page={page} query={rowSearch} loading={loading || exporting} onMore={()=>{if(generated)void generate(generated,page);}}>
      {embedded && partyAccount?.active && partyAccountId && settlement &&
        <Button type="button" onClick={()=>startPersonEntry({personId:partyAccountId,action:settlement})}>
          {settlement==="RECEIVE" ? "Receive payment" : "Make payment"}
        </Button>}
      {ledgerTools}
    </LedgerResult>}
    {!embedded&&!page&&!loading&&!error&&<section className="credit-empty"><p>Choose an account to view its ledger.</p></section>}
  </div>;
}
function EmbeddedLedgerHeader() {
  const {setCurrentView}=useApp();
  return <WorkspacePageHeader view="accounts" actions={
    <Button type="button" variant="secondary" onClick={()=>setCurrentView("accounts")}>Cash & bank</Button>
  }/>;
}
function LedgerResult({page,query,loading,onMore,children}:{page:AccountLedgerPage;query:string;loading:boolean;onMore:()=>void;children?:ReactNode}) {
  const account=page.account;
  const term=query.trim().toLocaleLowerCase();
  const rows=term ? page.rows.filter(row=>[row.description,row.date,row.party,row.sourceId,row.debitName,row.creditName]
    .some(value=>value?.toLocaleLowerCase().includes(term))) : page.rows;
  return <section className="credit-detail" aria-label="Account ledger">
    <div className="ledger-result-header"><p className="credit-eyebrow">{account.accountNumber} · {account.kind}{!account.active?" · Archived":""}</p>
      <h2 className="ledger-title">{account.name}</h2>
      <p className="credit-help">{page.from==="0001-01-01"?"All history":formatDisplayDate(page.from)} to {formatDisplayDate(page.to)}</p>
    </div>
    <dl className="credit-metrics ledger-metrics">
      <div><dt>Opening balance</dt><dd>{ledgerAmount(page.openingMinor,true)}</dd></div>
      <div><dt>Total debit</dt><dd>{ledgerAmount(page.debitMinor)}</dd></div>
      <div><dt>Total credit</dt><dd>{ledgerAmount(page.creditMinor)}</dd></div>
      <div><dt>Closing balance</dt><dd>{ledgerAmount(page.closingMinor,true)}</dd></div>
    </dl>
    {children}
    <div className="credit-table-scroll" role="region" aria-label="Ledger entries" tabIndex={0}>
      <table className="credit-table ledger-table" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">Date / description</th><th scope="col">Debit account</th><th scope="col">Credit account</th><th scope="col" className="credit-number">Debit</th><th scope="col" className="credit-number">Credit</th><th scope="col" className="credit-number">Balance</th></tr></thead>
        <tbody role="rowgroup">{rows.map(row=><tr role="row" key={row.id}>
          <td role="cell" className="ledger-row-description"><strong>{formatDisplayDate(row.date)}</strong><span>{row.description}</span>{row.party&&<small>{row.partyNumber} · {row.party}</small>}
            <details className="ledger-entry-reference"><summary>Details</summary>
              <small>{row.source} · {row.sourceId}</small>
              <small className="ledger-mobile-label">Debit account {row.debitNumber} · {row.debitName}</small>
              <small className="ledger-mobile-label">Credit account {row.creditNumber} · {row.creditName}</small>
            </details></td>
          <td role="cell" className="ledger-counterpart"><strong>{row.debitNumber}</strong><small>{row.debitName}</small></td>
          <td role="cell" className="ledger-counterpart"><strong>{row.creditNumber}</strong><small>{row.creditName}</small></td>
          <td role="cell" className="credit-number"><small className="ledger-mobile-label">Debit</small>{row.debitMinor==="0"?"—":ledgerAmount(row.debitMinor)}</td>
          <td role="cell" className="credit-number"><small className="ledger-mobile-label">Credit</small>{row.creditMinor==="0"?"—":ledgerAmount(row.creditMinor)}</td>
          <td role="cell" className="credit-number ledger-row-balance"><small className="ledger-mobile-label">Balance</small>{ledgerAmount(row.balanceMinor,true)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length&&<p>{term?"No matching loaded entries.":"No entries in this period."}</p>}
    <div className="ledger-footer"><span className="credit-help">{term ? `${rows.length} matches in ` : ""}{page.rows.length} of {page.count} entries</span>{page.hasMore&&<Button type="button" variant="secondary" disabled={loading} onClick={onMore}>Load more entries</Button>}</div>
  </section>;
}
