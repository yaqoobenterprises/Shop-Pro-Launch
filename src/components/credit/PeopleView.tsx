import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Search } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { ledgerAmount } from "../../services/accountLedgerService";
import { readPeople, readPerson, type PeoplePage, type ShopPerson } from "../../services/peopleService";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { Select } from "../common/Select";
import { useConfirmation } from "../common/useConfirmation";
import { usePeoplePosting } from "./usePeoplePosting";
import { PersonHistory } from "./PersonHistory";
import "./customer-credit.css";

const emptyProfile={name:"",phone:"",notes:""};

export function PeopleView() {
  const {user,isDemoMode}=useAuth();
  if(!user || isDemoMode || !["OWNER","MANAGER"].includes(user.role)) {
    return <div className="sp-workspace-page"><WorkspacePageHeader view="people" /><p>Owner or manager access is required.</p></div>;
  }
  return <PeopleWorkspace key={user.id+":"+user.organization_id} scope={user.organization_id+":"+user.id} organizationId={user.organization_id}/>;
}

function PeopleWorkspace({scope,organizationId}:{scope:string;organizationId:string}) {
  const {creditCustomerId,openAccountLedger,openPartyAccount,startPersonEntry}=useApp();
  const [selection,setSelection]=useState<string|null|undefined>();
  const selectedId=selection===undefined ? creditCustomerId : selection;
  const [person,setPerson]=useState<ShopPerson>();
  const [search,setSearch]=useState("");
  const [term,setTerm]=useState("");
  const [state,setState]=useState<"active"|"archived">("active");
  const [page,setPage]=useState<PeoplePage>();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [form,setForm]=useState<typeof emptyProfile>();
  const {confirm,confirmationDialog}=useConfirmation();
  const epoch=useRef(0);
  const load=useCallback(async(previous?:PeoplePage)=>{
    const request=++epoch.current;
    setLoading(true);setError("");
    try {
      if(selectedId) {
        const detail=await readPerson(selectedId);
        if(request===epoch.current) setPerson(detail);
      } else {
        const result=await readPeople(term,state,previous);
        if(request===epoch.current) setPage(previous ? {...result,people:[...previous.people,...result.people]} : result);
      }
    } catch(failure) {
      if(request===epoch.current) setError(failure instanceof Error ? failure.message : "People could not be loaded.");
    } finally { if(request===epoch.current) setLoading(false); }
  },[selectedId,term,state]);
  const invalidate=useCallback(()=>{epoch.current++;},[]);
  useEffect(()=>{void load();return invalidate;},[load,invalidate]);
  useLedgerRefresh(load,organizationId);
  const posting=usePeoplePosting("shop-pro:people:"+scope,receipt=>{
    setForm(undefined);
    if(receipt.person) {
      setPerson(receipt.person);
      setSelection(receipt.person.id);
    }
    void load();
  });
  const postingLocked=posting.busy || Boolean(posting.pending);
  const profile=person && [person.id,person.receivable?.id,person.payable?.id].includes(selectedId || "") ? person : undefined;
  return <div className="sp-workspace-page credit-workspace people-workspace">
    <WorkspacePageHeader view="people" actions={<Button type="button" disabled={postingLocked}
      onClick={()=>{setSelection(null);setForm(emptyProfile);posting.clearError();}}><Plus size={16} aria-hidden="true"/>Add person</Button>}/>
    {confirmationDialog}
    {posting.pending && <div className="credit-info" role="status">
      <Button type="button" variant="secondary" disabled={posting.busy} onClick={()=>void posting.submit()}>Check posting</Button>
    </div>}
    {(error || posting.error) && <p className="credit-error" role="alert">{error || posting.error}
      {error && <> <button type="button" onClick={()=>void load()}>Retry</button></>}</p>}
    {form && <form className="credit-detail credit-form" onSubmit={event=>{
      event.preventDefault();
      const editing=Boolean(profile);
      void posting.submit({action:editing ? "EDIT" : "CREATE",
        data:{...form,...(profile ? {personId:profile.id,version:String(profile.version)} : {})}});
    }}>
      <h2>{profile ? "Edit person" : "Add person"}</h2>
      <fieldset disabled={postingLocked}>
        <Input label="Name" required maxLength={150} value={form.name} onChange={event=>setForm({...form,name:event.target.value})}/>
        <Input label="Phone (optional)" type="tel" maxLength={40} value={form.phone} onChange={event=>setForm({...form,phone:event.target.value})}/>
        <Input label="Note (optional)" maxLength={500} value={form.notes} onChange={event=>setForm({...form,notes:event.target.value})}/>
      </fieldset>
      <div className="credit-form-actions">
        <Button type="button" variant="secondary" disabled={posting.busy} onClick={()=>setForm(undefined)}>Cancel</Button>
        <Button type="submit" disabled={postingLocked || !form.name.trim()}>Save</Button>
      </div>
    </form>}
    {selectedId && <Button type="button" variant="ghost" className="self-start" onClick={()=>{setSelection(null);setForm(undefined);}}><ArrowLeft size={16} aria-hidden="true"/>All people</Button>}
    {profile && <section className="credit-detail">
      <div className="credit-customer-heading">
        <div><h2>{profile.name}</h2>{profile.phone && <p>{profile.phone}</p>}{profile.notes && <p>{profile.notes}</p>}</div>
        <div className="credit-actions">
          <Button type="button" variant="secondary" disabled={postingLocked} onClick={()=>setForm({name:profile.name,phone:profile.phone,notes:profile.notes})}>Edit</Button>
          <Button type="button" variant="secondary" disabled={postingLocked} onClick={()=>void (async()=>{
            if(profile.active && !await confirm({title:"Archive this person?",description:"Their transaction history stays available.",action:"Archive"})) return;
            await posting.submit({action:profile.active ? "ARCHIVE" : "RESTORE",data:{personId:profile.id,version:String(profile.version)}});
          })()}>{profile.active ? "Archive" : "Restore"}</Button>
        </div>
      </div>
      <dl className="credit-metrics people-balances">
        <div><dt>Owes you</dt><dd>{ledgerAmount(profile.receivable?.dueMinor || "0")}</dd>
          {profile.receivable?.advanceMinor && profile.receivable.advanceMinor!=="0" && <p>Advance received · {ledgerAmount(profile.receivable.advanceMinor)}</p>}
          {profile.receivable && <button className="credit-link" type="button" onClick={()=>openAccountLedger({number:profile.receivable?.accountNumber})}>Receivable history</button>}
          {profile.receivable && <p><button className="credit-link" type="button" onClick={()=>openPartyAccount("receivables",profile.receivable!.id)}>Manage credit sales</button></p>}
        </div>
        <div><dt>You owe</dt><dd>{ledgerAmount(profile.payable?.dueMinor || "0")}</dd>
          {profile.payable?.advanceMinor && profile.payable.advanceMinor!=="0" && <p>Advance paid · {ledgerAmount(profile.payable.advanceMinor)}</p>}
          {profile.payable && <button className="credit-link" type="button" onClick={()=>openAccountLedger({number:profile.payable?.accountNumber})}>Payable history</button>}
          {profile.payable && <p><button className="credit-link" type="button" onClick={()=>openPartyAccount("payables",profile.payable!.id)}>Manage credit purchases</button></p>}
        </div>
      </dl>
      {profile.active && <div className="people-quick-actions" role="group" aria-label="New entry for this person">
        {([["RECEIVE","Receive payment"],["PAY","Make payment"],["SALE","Credit sale"],["BILL","Credit purchase"]] as const)
          .map(([action,label])=><Button key={action} type="button" variant="secondary" disabled={postingLocked}
            onClick={()=>startPersonEntry({personId:profile.id,action})}>{label}</Button>)}
      </div>}
      <PersonHistory key={profile.id} personId={profile.id} organizationId={organizationId}/>
    </section>}
    {!selectedId && <>
      <form className="credit-filters" onSubmit={event=>{event.preventDefault();if(term===search.trim()) void load();else setTerm(search.trim());}}>
        <Input label="Find a person" type="search" leftIcon={<Search size={16} aria-hidden="true"/>} maxLength={150} value={search} onChange={event=>setSearch(event.target.value)}/>
        <Select aria-label="Person status" value={state} onChange={event=>{setState(event.target.value==="archived" ? "archived" : "active");setPage(undefined);}}>
          <option value="active">Active</option><option value="archived">Archived</option>
        </Select>
        <Button type="submit" variant="secondary" disabled={loading}>Search</Button>
      </form>
      <section className="credit-customer-list people-list" aria-label="People list">
        {page?.people.length ? <><div className="people-list-heading" aria-hidden="true"><span>Name</span><span>Owes you</span><span>You owe</span><span /></div>
          <ul>{page.people.map(item=><li key={item.id}>
          <button type="button" className="credit-customer-row" onClick={()=>{setSelection(item.id);setForm(undefined);}}>
            <span className="credit-customer-name"><strong>{item.name}</strong>{item.phone && <small>{item.phone}</small>}</span>
            <span className="credit-customer-balance"><small>Owes you</small>{ledgerAmount(item.receivable?.dueMinor || "0")}</span>
            <span className="credit-customer-balance"><small>You owe</small>{ledgerAmount(item.payable?.dueMinor || "0")}</span>
            <ChevronRight size={17} aria-hidden="true"/>
          </button>
        </li>)}</ul></> : !loading && !error && <p className="credit-empty">No people found.</p>}
        {page?.hasMore && <div className="credit-pagination"><Button type="button" variant="secondary" disabled={loading}
          onClick={()=>void load(page)}>Load more</Button></div>}
      </section>
      <details className="credit-help">
        <summary>Opening balances</summary>
        <div className="credit-actions">
          <Button type="button" variant="secondary" disabled={postingLocked} onClick={()=>openPartyAccount("receivables")}>Opening receivable or advance</Button>
          <Button type="button" variant="secondary" disabled={postingLocked} onClick={()=>openPartyAccount("payables")}>Opening payable or advance</Button>
        </div>
      </details>
    </>}
    {loading && <p role="status">Loading people…</p>}
  </div>;
}
