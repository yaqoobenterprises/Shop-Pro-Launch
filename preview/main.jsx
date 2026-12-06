import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FinanceWorkspace } from '../src/components/finance/FinanceWorkspace';
import { WorkspaceFrame } from '../src/components/layout/WorkspaceFrame';
import { useApp } from './context';
import { startPreview } from './database.mjs';
import './preview.css';
function Preview() {
  const [ready,setReady]=useState(false),[error,setError]=useState('');
  const {currentView,setCurrentView}=useApp();
  useEffect(()=>{let active=true;startPreview().then(()=>{if(active)setReady(true);}).catch(failure=>{if(active)setError(failure.message);});return()=>{active=false;};},[]);
  return <WorkspaceFrame notice={<aside className="preview-banner" aria-label="Sample preview notice"><strong>Sample preview</strong><span>Fictional entries only. Your real shop accounts are not connected.</span><button type="button" onClick={()=>window.location.reload()}>Restart sample</button></aside>}>
    {error?<section className="page-content"><h1>Sample shop could not start</h1><p role="alert">{error}</p><button onClick={()=>window.location.reload()}>Try again</button></section>:!ready?<section className="page-content"><h1>Yaqoob Enterprises</h1><p role="status">Preparing sample records… First load downloads the test database.</p></section>:currentView==='books'?<FinanceWorkspace/>:<section className="page-content"><header className="page-title"><h1>{currentView==='settings'?'Settings':'Historical records & account tools'}</h1></header><div className="panel space-y-4"><p>Account settings, LedgerMate and historical records are available in your signed-in Shop Pro. This sample lets you try the new sales, inventory, customer, supplier and accounting options in the same interface.</p><button type="button" className="button button-primary" onClick={()=>setCurrentView('books','overview')}>Return to overview</button></div></section>}
  </WorkspaceFrame>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Preview/></React.StrictMode>);
