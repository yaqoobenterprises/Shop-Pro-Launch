import { useEffect,useRef,useState } from "react";
import { Modal } from "../common/Modal";
import { drawAvatar,encodeAvatar,type CropSettings } from "../../lib/avatarCrop";
export function AvatarCropDialog({file,onClose,onChoose}:{file:File;onClose:()=>void;onChoose:(src:string)=>void}){
  const [image,setImage]=useState<HTMLImageElement|null>(null),[error,setError]=useState("");
  const [settings,setSettings]=useState<CropSettings>({zoom:1,x:50,y:50});
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    let active=true;
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{if(active){if(img.naturalWidth*img.naturalHeight>40_000_000){setError("Choose an image under 40 megapixels.");return;}setImage(img);}};
    img.onerror=()=>{if(active)setError("This image could not be opened.");};
    img.src=url;
    return()=>{active=false;URL.revokeObjectURL(url);};
  },[file]);
  useEffect(()=>{if(image&&canvas.current){try{drawAvatar(canvas.current,image,settings);}catch(e){setError(e instanceof Error?e.message:"Could not preview photo.");}}},[image,settings]);
  return <Modal isOpen onClose={onClose} title="Crop profile photo" maxWidth="md">
    <div className="p2-crop">
      <canvas ref={canvas} aria-label="Square crop preview" width="384" height="384"/>
      {!image&&!error&&<p role="status">Preparing photo…</p>}
      {(["zoom","x","y"] as const).map(key=><label key={key}>{key==="zoom"?"Zoom":key==="x"?"Horizontal position":"Vertical position"}<input type="range" min={key==="zoom"?1:0} max={key==="zoom"?3:100} step={key==="zoom"?.05:1} value={settings[key]} disabled={!image} onChange={e=>setSettings(s=>({...s,[key]:Number(e.target.value)}))}/></label>)}
      {error&&<p role="alert" className="p2-error">{error}</p>}
      <div className="p2-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="button" className="button button-primary" disabled={!image||Boolean(error)} onClick={()=>{try{if(canvas.current)onChoose(encodeAvatar(canvas.current));}catch(e){setError(e instanceof Error?e.message:"Could not save photo.");}}}>Use photo</button></div>
    </div>
  </Modal>;
}
