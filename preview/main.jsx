import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FinanceWorkspace } from '../src/components/finance/FinanceWorkspace';
import { BusinessShortcuts } from '../src/components/layout/BusinessShortcuts';
import { writeViewUrl } from '../src/lib/workspaceRouting';
import { startPreview } from './database.mjs';
import './preview.css';
function Preview() {
  const [ready,setReady]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let active=true;startPreview().then(()=>{if(active)setReady(true);}).catch(failure=>{if(active)setError(failure.message);});return()=>{active=false;};},[]);
  return <><aside className="preview-banner" aria-label="Sample preview notice"><strong>Shop Pro · SAMPLE PREVIEW</strong><span>Try fictional entries. Your real shop accounts are not connected. Reload restarts the sample books.</span><button type="button" onClick={()=>window.location.reload()}>Restart sample</button></aside><div className="preview-layout">{ready&&<aside className="sp-sidebar preview-sidebar" aria-label="Business records"><strong>Yaqoob Enterprises</strong><nav className="sp-sidebar-nav" aria-label="Business records navigation"><button onClick={()=>writeViewUrl('books','sale')}>New sale</button><BusinessShortcuts/></nav></aside>}<main className="preview-workspace">{error?<section className="p-6"><h1>Sample shop could not start</h1><p role="alert">{error}</p><button onClick={()=>window.location.reload()}>Try again</button></section>:ready?<><details className="preview-help"><summary>Suggested first test</summary><p>Add one “Stamp paper 500” and one “Typing” line. Choose “Sample customer”, take a partial payment, then check the invoice, stock and customer statement. Staff invitations and real cloud sign-in are unavailable here.</p></details><FinanceWorkspace/></>:<p role="status" className="p-6">Preparing the sample shop… First load downloads the test database.</p>}</main></div></>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Preview/></React.StrictMode>);
