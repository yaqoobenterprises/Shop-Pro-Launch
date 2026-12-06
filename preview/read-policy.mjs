import { session } from './database.mjs';
export async function requireAuthoritativeCloudRead(principal) {
  if(principal?.id!==session.user || principal?.organizationId!==session.org) throw new Error('This sample shop is unavailable.');
}
