import { DEMO_ORGANIZATION_ID,DEMO_USER_ID } from '../src/services/demoModeService';
export const isDemoOrganization=org=>!org||org===DEMO_ORGANIZATION_ID;
export const isOnline=()=>true;
export async function requireAuthoritativeCloudRead(principal){if(principal?.id!==DEMO_USER_ID||principal?.organizationId!==DEMO_ORGANIZATION_ID)throw new Error('Sample inventory is unavailable.');}
