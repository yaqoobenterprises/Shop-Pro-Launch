import { useSyncExternalStore } from 'react';
import { session } from './database.mjs';
import { WORKSPACE_NAVIGATION, writeViewUrl } from '../src/lib/workspaceRouting';
let newEntryRequestId=0,commandOpen=false;
const refreshData=()=>{};
const setCurrentView=(view,tab)=>writeViewUrl(view,tab);
const startNewEntry=()=>{newEntryRequestId++;writeViewUrl('books','sale');};
const setIsCommandPaletteOpen=value=>{commandOpen=typeof value==='function'?value(commandOpen):value;window.dispatchEvent(new Event(WORKSPACE_NAVIGATION));};
function subscribe(change){window.addEventListener(WORKSPACE_NAVIGATION,change);window.addEventListener('popstate',change);return()=>{window.removeEventListener(WORKSPACE_NAVIGATION,change);window.removeEventListener('popstate',change);};}
const snapshot=()=>`${window.location.search}:${newEntryRequestId}:${commandOpen}`;
export function useApp(){useSyncExternalStore(subscribe,snapshot,snapshot);return{newEntryRequestId,refreshData,booksActive:true,currentView:new URLSearchParams(window.location.search).get('view')||'books',setCurrentView,startNewEntry,isCommandPaletteOpen:commandOpen,setIsCommandPaletteOpen};}
export const useAuth=()=>({user:{id:session.user,role:'OWNER',full_name:session.name,organization_id:session.org},organization:{id:session.org,name:'Yaqoob Enterprises',owner_name:session.name,currency:'PKR',timezone:'Asia/Karachi'},isDemoMode:false,hasPinSetup:false,signOut:async()=>window.location.reload(),lock:()=>{}});
