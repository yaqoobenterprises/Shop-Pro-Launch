import { UserRound } from "lucide-react";
import { useEffect,useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { AvatarPicker } from "./AvatarPicker";
import { BusinessProfileSection } from "./BusinessProfileSection";
import { LoginEmailSettings } from "./LoginEmailSettings";
import "./profile-settings.css";
export function ProfileSettingsSection(){
  const {user,updateProfile,isDemoMode}=useAuth();
  const [fullName,setFullName]=useState(user?.full_name||""),[avatar,setAvatar]=useState<string|null>(user?.avatar_url||null);
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{setFullName(user?.full_name||"");setAvatar(user?.avatar_url||null);},[user?.id,user?.full_name,user?.avatar_url]);
  const dirty=fullName!==(user?.full_name||"")||avatar!==(user?.avatar_url||null);
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  const disabled=busy||!user||isDemoMode;
  return <div id="profile" className="p2-profile">
    <header className="reference-section-heading"><span className="settings-icon"><UserRound size={20} aria-hidden="true"/></span><h2>Profile</h2></header>
    <section className="workspace-panel settings-section p-5 p2-card reference-personal-card">
      <h2>Personal information</h2>
      <form className="p2-form" data-settings-unsaved={dirty?"true":undefined} onSubmit={async e=>{e.preventDefault();if(disabled)return;setBusy(true);setError("");setMessage("");try{const result=await updateProfile({full_name:fullName,avatar_url:avatar});if(!result.success){setError(result.error||"Could not save profile.");return;}setMessage("Profile updated.");}finally{setBusy(false);}}}>
        <AvatarPicker value={avatar} name={fullName} disabled={disabled} onChange={value=>{setAvatar(value);setMessage("");}}/>
        <div className="reference-personal-fields">
        <label className="settings-field"><span>Full name</span><input autoComplete="name" required maxLength={80} value={fullName} disabled={disabled} onChange={e=>{setFullName(e.target.value);setMessage("");}}/></label>
        <div className="p2-actions">{dirty&&<button type="button" className="button button-secondary" disabled={disabled} onClick={()=>{setFullName(user?.full_name||"");setAvatar(user?.avatar_url||null);setError("");}}>Discard</button>}<button type="submit" className="button button-primary" disabled={disabled||!dirty}>{busy?"Saving…":"Save changes"}</button></div>
        </div>
        {error&&<p role="alert" className="p2-error">{error}</p>}{message&&<p role="status" className="p2-message">{message}</p>}
      </form>
      <LoginEmailSettings/>
    </section>
    <BusinessProfileSection/>
  </div>;
}
