import { session } from './database.mjs';
import { writeViewUrl } from '../src/lib/workspaceRouting';
const app={newEntryRequestId:0,refreshData:()=>{},booksActive:true,currentView:'books',setCurrentView:(view,tab)=>{if(view==='books')writeViewUrl(view,tab);}};
export const useApp=()=>app;
export const useAuth=()=>({user:{id:session.user,role:'OWNER',full_name:session.name,organization_id:session.org},organization:{id:session.org,name:'Yaqoob Enterprises'},isDemoMode:false});
