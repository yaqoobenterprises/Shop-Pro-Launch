import { AutoGrowTextarea } from "../common/AutoGrowTextarea";
import { useEffect,useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { businessFields, type BusinessFields } from "../../services/businessProfileService";
export function BusinessProfileSection(){
  const {user,organization,saveBusinessProfile,isDemoMode}=useAuth();
  const [form,setForm]=useState(()=>businessFields(organization)),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const {id,name,email,phone,address}=organization;
  useEffect(()=>{setForm(businessFields({name,email,phone,address}));setError("");},[id,name,email,phone,address]);
  const canEdit=user?.role==="OWNER"&&user.organization_id===id&&!isDemoMode;
  const dirty=JSON.stringify(form)!==JSON.stringify(businessFields(organization));
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  const change=(key:keyof BusinessFields,value:string)=>{setForm(s=>({...s,[key]:value}));setMessage("");};
  return <section className="workspace-panel settings-section p-5 p2-card">
    <h2>Business information</h2>
    {!canEdit&&<p className="p2-message">Only the business owner can edit these details.</p>}
    <form className="p2-form" data-settings-unsaved={dirty?"true":undefined} onSubmit={async e=>{e.preventDefault();if(!canEdit||busy)return;setBusy(true);setError("");setMessage("");try{const result=await saveBusinessProfile(form);if(!result.success){setError(result.error||"Could not save business details.");return;}setMessage(result.warning||"Business information saved.");}finally{setBusy(false);}}}>
      <div className="p2-grid">
        <label className="settings-field"><span>Business name</span><input autoComplete="organization" maxLength={255} required value={form.name} disabled={!canEdit||busy} onChange={e=>change("name",e.target.value)}/></label>
        <label className="settings-field"><span>Business email</span><input type="email" autoComplete="email" maxLength={254} value={form.email} disabled={!canEdit||busy} onChange={e=>change("email",e.target.value)}/></label>
        <label className="settings-field"><span>Phone number</span><input type="tel" autoComplete="tel" maxLength={50} value={form.phone} disabled={!canEdit||busy} onChange={e=>change("phone",e.target.value)}/></label>
      </div>
      <label className="settings-field"><span>Business address</span><AutoGrowTextarea autoComplete="street-address" maxLength={1000} rows={3} value={form.address} disabled={!canEdit||busy} onChange={e=>change("address",e.target.value)}/></label>
      {error&&<p role="alert" className="p2-error">{error}</p>}{message&&<p role="status" className="p2-message">{message}</p>}
      {canEdit&&<div className="p2-actions">{dirty&&<button type="button" className="button button-secondary" disabled={busy} onClick={()=>{setForm(businessFields(organization));setError("");}}>Discard</button>}<button type="submit" className="button button-primary" disabled={busy||!dirty}>{busy?"Saving…":"Save business details"}</button></div>}
    </form>
  </section>;
}
