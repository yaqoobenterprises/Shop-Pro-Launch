import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Organization, UserProfile, UserRole } from '../types';

const ROLES: readonly string[] = ['OWNER', 'MANAGER', 'CASHIER'];

/** Display metadata cannot create a shop, membership, or role. */
export async function loadVerifiedCloudWorkspace(client: SupabaseClient, authUser: User) {
  const profileResult = await client.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
  if (profileResult.error || !profileResult.data?.organization_id || profileResult.data.id !== authUser.id) {
    throw new Error('Your shop profile could not be verified. Ask the owner to check your invitation and access.');
  }
  const profile = profileResult.data as UserProfile;
  const [membershipResult, organizationResult] = await Promise.all([
    client.from('organization_members').select('organization_id,user_id,role,is_active')
      .eq('organization_id', profile.organization_id).eq('user_id', authUser.id).maybeSingle(),
    client.from('organizations').select('*').eq('id', profile.organization_id).maybeSingle(),
  ]);
  const member = membershipResult.data;
  const organization = organizationResult.data as Organization | null;
  if (membershipResult.error || !member?.is_active || member.user_id !== authUser.id ||
      member.organization_id !== profile.organization_id || !ROLES.includes(member.role)) {
    throw new Error('Your shop membership is inactive or could not be verified. Ask the owner to check your access.');
  }
  if (organizationResult.error || !organization || organization.id !== member.organization_id) {
    throw new Error('Your shop could not be verified. Check your connection and sign in again.');
  }
  return {
    profile: { ...profile, role: member.role as UserRole, is_active: true },
    organization,
  };
}
