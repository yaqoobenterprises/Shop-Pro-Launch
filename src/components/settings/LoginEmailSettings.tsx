import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { requestLoginEmailChange } from "../../services/businessProfileService";
import { Modal } from "../common/Modal";
export function LoginEmailSettings(){
  const {user,isCloudAccount,isDemoMode}=useAuth();
  const [open,setOpen]=useState(false),[next,setNext]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  return <div className="p2-login">
    <label className="settings-field"><span>Login email</span><input value={user?.email||""} readOnly type="email" autoComplete="email"/></label>
    <button type="button" className="button button-secondary" disabled={!user||!isCloudAccount||isDemoMode} onClick={()=>{setNext("");setError("");setOpen(true);}}>Change email</button>
    {message&&<p role="status" className="p2-message">{message}</p>}
    <Modal isOpen={open} isBusy={busy} onClose={()=>setOpen(false)} title="Change login email" description="Your sign-in email is separate from your business email." maxWidth="md">
      <form className="p2-form" onSubmit={async e=>{e.preventDefault();if(!user||busy)return;setBusy(true);setError("");try{const result=await requestLoginEmailChange(user,next,isCloudAccount);if(!result.success){setError(result.error);return;}setMessage("Email change requested. Follow the confirmation links sent by the authentication service. Sign in again after confirmation.");setOpen(false);}finally{setBusy(false);}}}>
        <label className="settings-field"><span>New login email</span><input required type="email" autoComplete="email" maxLength={254} value={next} disabled={busy} onChange={e=>setNext(e.target.value)}/></label>
        {error&&<p role="alert" className="p2-error">{error}</p>}
        <div className="p2-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy||!next.trim()}>{busy?"Sending…":"Request change"}</button></div>
      </form>
    </Modal>
  </div>;
}
