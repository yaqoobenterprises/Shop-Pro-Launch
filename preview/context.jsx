import { DEMO_ORGANIZATION,DEMO_PROFILE } from '../src/services/demoModeService';
const unavailable=async()=>({success:false,error:'Account settings are available in the signed-in Shop Pro.'});
const user={...DEMO_PROFILE,avatar_url:undefined,full_name:'Sample owner'};
const organization={...DEMO_ORGANIZATION,name:'Yaqoob Enterprises',owner_name:'Sample owner',region_configured:true};
export const useAuth=()=>({user,organization,isDemoMode:true,isCloudAccount:false,isSupabaseReady:false,hasPinSetup:false,signOut:async()=>window.location.reload(),exitDemoMode:async()=>window.location.reload(),lock:()=>{},updateProfile:unavailable,updateProfilePhoto:unavailable,setupPin:unavailable,updatePin:unavailable,changePassword:unavailable,updatePassword:unavailable,updateOrganization:()=>{}});
