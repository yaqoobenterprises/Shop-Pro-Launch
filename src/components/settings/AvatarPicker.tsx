import { useEffect,useRef,useState } from "react";
import { Camera, Shuffle, UserRound, X, Check } from "lucide-react";
import { AVATARS,randomAvatar } from "../../lib/avatarLibrary";
import { UserAvatar } from "../common/UserAvatar";
import { Modal } from "../common/Modal";
import { AvatarCropDialog } from "./AvatarCropDialog";
export function AvatarPicker({value,name,disabled,onChange}:{value:string|null;name:string;disabled:boolean;onChange:(value:string|null)=>void}){
  const [open,setOpen]=useState(false),[photo,setPhoto]=useState<File|null>(null),[error,setError]=useState("");
  const input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(disabled){setOpen(false);setPhoto(null);}},[disabled]);
  return <div className="p2-avatar-area">
    <UserAvatar src={value||""} name={name||"Shop Owner"} size="2xl"/>
    <div className="p2-avatar-actions">
      <button ref={trigger} type="button" className="button button-secondary" disabled={disabled} onClick={()=>setOpen(true)}><UserRound size={16}/>Choose avatar</button>
      <button type="button" className="button button-secondary" disabled={disabled} onClick={()=>onChange(randomAvatar(value))}><Shuffle size={16}/>Random</button>
      <button type="button" className="button button-secondary" disabled={disabled} onClick={()=>input.current?.click()}><Camera size={16}/>Upload photo</button>
      {value&&<button type="button" className="settings-secondary-action" disabled={disabled} onClick={()=>onChange(null)}><X size={14}/>Remove</button>}
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Profile photo" className="sr-only" disabled={disabled} onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";setError("");if(!file)return;
      if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>12*1024*1024){setError("Choose a JPG, PNG or WebP photo under 12 MB.");return;}
      setPhoto(file);
    }}/>
    {error&&<p role="alert" className="p2-error">{error}</p>}
    <Modal isOpen={open} onClose={()=>setOpen(false)} title="Choose avatar" maxWidth="lg" returnFocusRef={trigger}>
      <div className="p2-avatar-grid">{AVATARS.map((src,i)=><button key={src} type="button" aria-label={"Avatar "+(i+1)} aria-pressed={value===src} onClick={()=>{onChange(src);setOpen(false);}}><img src={src} alt="" loading="lazy"/>{value===src&&<Check size={14}/>}</button>)}</div>
    </Modal>
    {photo&&<AvatarCropDialog file={photo} onClose={()=>setPhoto(null)} onChoose={src=>{onChange(src);setPhoto(null);}}/>}
  </div>;
}
