import { useCallback, useEffect, useRef, useState } from "react";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readAccountCatalog, readAccountLedger, ledgerAmount, type LedgerAccountCode, type AccountLedgerPage, type AccountLedgerQuery } from "../../services/accountLedgerService";
import { formatDisplayDate } from "../../lib/dates";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import "../credit/customer-credit.css";
import "./account-ledgers.css";

export function AccountLedgers({ initialNumber = "", initialSourceId, organizationId }: { initialNumber?: string; initialSourceId?: string; organizationId: string }) {
  const today=useBusinessDate();
  const [search,setSearch]=useState("");
  const [term,setTerm]=useState("");
  const [catalog,setCatalog]=useState<LedgerAccountCode[]>([]);
  const [moreAccounts,setMoreAccounts]=useState(false);
  const [accountNumber,setAccountNumber]=useState(initialNumber);
  const [from,setFrom]=useState("");
  const [to,setTo]=useState(today);
  const [page,setPage]=useState<AccountLedgerPage>();
  const [generated,setGenerated]=useState<AccountLedgerQuery>();
  const [loading,setLoading]=useState(false);
  const [catalogLoading,setCatalogLoading]=useState(true);
  const [error,setError]=useState("");
  const [catalogError,setCatalogError]=useState("");
  const request=useRef(0),catalogRequest=useRef(0);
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
    if(!previous){setPage(undefined);setGenerated(query);}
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
  const clearSelection=()=>{request.current++;setPage(undefined);setGenerated(undefined);setLoading(false);setError("");};
  const select=(number:string)=>{setAccountNumber(number);clearSelection();};
  const selected=catalog.find(a=>a.accountNumber===accountNumber);
  return <div className="sp-workspace-page credit-workspace simple-ledger">
    <WorkspacePageHeader view="accounts" description="Account codes and double-entry ledgers." />
    <form className="credit-filters" onSubmit={event=>{event.preventDefault();if(term===search.trim())void loadCatalog();else setTerm(search.trim());}}>
      <Input label="Find account by name or code" value={search} maxLength={100} onChange={event=>setSearch(event.target.value)} />
      <Button type="submit" variant="secondary" disabled={catalogLoading}>Search</Button>
    </form>
    {catalogError && <p className="credit-error" role="alert">{catalogError} <button type="button" onClick={()=>void loadCatalog()}>Retry</button></p>}
    <form className="ledger-generation" onSubmit={event=>{
      event.preventDefault();
      if(!accountNumber||!to||(from&&from>to)||to>today){setError("Choose an account code and valid dates.");return;}
      void generate({accountNumber,from,to});
    }}>
      <label className="credit-field ledger-account-select">Account code
        <select aria-label="Account code" value={accountNumber} required onChange={event=>select(event.target.value)}>
          <option value="">Choose an account</option>
          {accountNumber&&!selected&&<option value={accountNumber}>{accountNumber}</option>}
          {catalog.map(a=><option key={a.accountNumber} value={a.accountNumber}>{a.accountNumber} · {a.name}{!a.active?" (Archived)":""}</option>)}
        </select>
      </label>
      <Input type="date" label="From (optional)" value={from} max={to||today} onChange={event=>{setFrom(event.target.value);clearSelection();}} />
      <Input type="date" label="To" value={to} required max={today} onChange={event=>{setTo(event.target.value);clearSelection();}} />
      <Button type="submit" disabled={!accountNumber||loading||catalogLoading}>Generate ledger</Button>
    </form>
    {catalogLoading && <p role="status">Loading account codes…</p>}
    {moreAccounts && <p className="credit-help">More accounts match. Search by account code or name.</p>}
    {loading && <p role="status">Verifying ledger…</p>}
    {error && <p className="credit-error" role="alert">{error}</p>}
    {page && <LedgerResult page={page} loading={loading} onMore={()=>{if(generated)void generate(generated,page);}} />}
    {!page&&!loading&&!error&&<section className="credit-empty"><p>Choose an individual or control account to view its debit, credit and running balance.</p></section>}
  </div>;
}
function LedgerResult({page,loading,onMore}:{page:AccountLedgerPage;loading:boolean;onMore:()=>void}) {
  const account=page.account;
  return <section className="credit-detail" aria-label="Account ledger">
    <div><p className="credit-eyebrow">{account.accountNumber} · {account.kind}{!account.active?" · Archived":""}</p>
      <h2 className="ledger-title">{account.name}</h2>
      <p className="credit-help">{page.from==="0001-01-01"?"All history":formatDisplayDate(page.from)} to {formatDisplayDate(page.to)}</p>
      {(account.scope==="receivable"||account.scope==="payable")&&<p className="credit-help">Individual net balance includes advances. Due and advance control accounts remain separate.</p>}
    </div>
    <dl className="credit-metrics ledger-metrics">
      <div><dt>Opening balance</dt><dd>{ledgerAmount(page.openingMinor,true)}</dd></div>
      <div><dt>Total debit</dt><dd>{ledgerAmount(page.debitMinor)}</dd></div>
      <div><dt>Total credit</dt><dd>{ledgerAmount(page.creditMinor)}</dd></div>
      <div><dt>Closing balance</dt><dd>{ledgerAmount(page.closingMinor,true)}</dd></div>
    </dl>
    <div className="credit-table-scroll" role="region" aria-label="Ledger entries" tabIndex={0}>
      <table className="credit-table ledger-table">
        <thead><tr><th>Date / description</th><th>Debit account</th><th>Credit account</th><th className="credit-number">Debit</th><th className="credit-number">Credit</th><th className="credit-number">Balance</th></tr></thead>
        <tbody>{page.rows.map(row=><tr key={row.id}>
          <td><strong>{formatDisplayDate(row.date)}</strong><span>{row.description}</span>{row.party&&<small>{row.partyNumber} · {row.party}</small>}</td>
          <td><strong>{row.debitNumber}</strong><small>{row.debitName}</small></td>
          <td><strong>{row.creditNumber}</strong><small>{row.creditName}</small></td>
          <td className="credit-number">{row.debitMinor==="0"?"—":ledgerAmount(row.debitMinor)}</td>
          <td className="credit-number">{row.creditMinor==="0"?"—":ledgerAmount(row.creditMinor)}</td>
          <td className="credit-number">{ledgerAmount(row.balanceMinor,true)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!page.rows.length&&<p>No entries in this period.</p>}
    <div className="ledger-footer"><span className="credit-help">{page.rows.length} of {page.count} entries</span>{page.hasMore&&<Button type="button" variant="secondary" disabled={loading} onClick={onMore}>Load more entries</Button>}</div>
  </section>;
}
