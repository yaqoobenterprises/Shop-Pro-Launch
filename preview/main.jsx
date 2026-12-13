import React,{lazy,Suspense,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppProvider,useApp} from '../src/context/AppContext';
import {WorkspaceFrame} from '../src/components/layout/WorkspaceFrame';
import {ToastContainer} from '../src/components/common/ToastContainer';
import {I18nProvider} from '../src/i18n';
import {startPreview} from './database.mjs';
import '../src/design-system/styles';
import './preview.css';
import { applyTheme, getSavedTheme } from '../src/lib/theme';
applyTheme(getSavedTheme());
const Inventory=lazy(()=>import('../src/components/inventory/InventoryView').then(module=>({default:module.InventoryView})));
const Customers=lazy(()=>import('../src/components/parties/PartyBookView').then(module=>({default:()=> <module.PartyBookView kind="CUSTOMER"/>})));
const Suppliers=lazy(()=>import('../src/components/parties/PartyBookView').then(module=>({default:()=> <module.PartyBookView kind="SUPPLIER"/>})));
const Overview=lazy(()=>import('../src/components/dashboard/LedgerDashboardView').then(module=>({default:module.LedgerDashboardView})));
const Cashbook=lazy(()=>import('../src/components/chat/ChatView').then(module=>({default:module.ChatView})));
const Entries=lazy(()=>import('../src/components/sales/TransactionsExplorerView').then(module=>({default:module.TransactionsExplorerView})));
const Accounts=lazy(()=>import('../src/components/accounts/AccountsView').then(module=>({default:module.AccountsView})));
const Reports=lazy(()=>import('../src/components/reports/LedgerReportsView').then(module=>({default:module.LedgerReportsView})));
const Settings=lazy(()=>import('../src/components/settings/LedgerSettingsView').then(module=>({default:module.LedgerSettingsView})));
const Assistant=lazy(()=>import('../src/components/chat/LedgerMateView').then(module=>({default:module.LedgerMateView})));
const Expense=lazy(()=>import('../src/components/expenses/QuickExpenseModal').then(module=>({default:module.QuickExpenseModal})));
const Help=lazy(()=>import('../src/components/layout/ShortcutsHelpModal').then(module=>({default:module.ShortcutsHelpModal})));
function Workspace(){
  const {currentView,setCurrentView,isQuickExpenseOpen,isShortcutsHelpOpen}=useApp();
  useEffect(()=>{setCurrentView('inventory');},[setCurrentView]);
  const views={inventory:Inventory,customers:Customers,suppliers:Suppliers,dashboard:Overview,chat:Cashbook,sales:Entries,accounts:Accounts,reports:Reports,settings:Settings,ai:Assistant},View=views[currentView]||Inventory;
  return <WorkspaceFrame view={currentView} notice={<aside className="preview-banner" aria-label="Sample preview notice"><strong>Sample preview</strong><span>Fictional entries only. Your real shop accounts are not connected.</span><button type="button" onClick={()=>window.location.reload()}>Restart sample</button></aside>} overlays={<><Suspense fallback={null}>{isQuickExpenseOpen&&<Expense/>}{isShortcutsHelpOpen&&<Help/>}</Suspense><ToastContainer/></>}><Suspense fallback={<p role="status" className="p-6">Opening page…</p>}><View/></Suspense></WorkspaceFrame>;
}
function Preview(){const [ready,setReady]=useState(false),[error,setError]=useState('');useEffect(()=>{let active=true;startPreview().then(()=>{if(active)setReady(true);}).catch(failure=>{if(active)setError(failure.message);});return()=>{active=false;};},[]);return error?<section className="page-content"><h1>Sample could not start</h1><p role="alert">{error}</p></section>:ready?<I18nProvider><AppProvider><Workspace/></AppProvider></I18nProvider>:<section className="page-content"><h1>Shop Pro</h1><p role="status">Preparing sample inventory… First load downloads the test database.</p></section>;}
createRoot(document.getElementById('root')).render(<React.StrictMode><Preview/></React.StrictMode>);
