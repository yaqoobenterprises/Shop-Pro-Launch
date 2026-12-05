import { getSecurityPrincipal, requireOrganization } from '../lib/security';
import { getSupabaseClient } from '../lib/supabase';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
export interface ShopStaff { userId: string; name: string; email: string; role: 'OWNER' | 'MANAGER' | 'CASHIER'; active: boolean; version: number; emailConfirmed: boolean }
async function owner(org: string) {
  const principal = requireOrganization(org);
  if (principal.role !== 'OWNER') throw new Error('Only the owner can manage staff access.');
  await requireAuthoritativeCloudRead(principal, 'staff access'); return principal;
}
function current(org: string, id: string) { if (getSecurityPrincipal()?.id !== id || getSecurityPrincipal()?.organizationId !== org) throw new Error('Account changed. Reopen staff access after signing in.'); }
export const financeStaffService = {
  async list(org: string): Promise<ShopStaff[]> {
    const principal = await owner(org), { data, error } = await getSupabaseClient().rpc('finance_staff_list');
    current(org, principal.id); if (error) throw new Error(error.message); return data.rows;
  },
  async change(org: string, staff: ShopStaff, role: string, active: boolean, reason: string) {
    const principal = await owner(org), { error } = await getSupabaseClient().rpc('finance_staff_access', { p_user: staff.userId, p_role: role, p_active: active, p_version: staff.version, p_reason: reason });
    current(org, principal.id); if (error) throw new Error(error.message);
  },
  async invite(org: string, requestId: string, name: string, email: string, role: string): Promise<{ invitationLink: string | null; status: string }> {
    const principal = await owner(org), { data, error } = await getSupabaseClient().auth.getSession();
    if (error || data.session?.user.id !== principal.id) throw new Error('A matching owner session is required.');
    const response = await fetch('/api/staff-invite', { method: 'POST', cache: 'no-store', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId, name, email, role }), signal: AbortSignal.timeout(30000) });
    current(org, principal.id); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Invitation could not be confirmed.'); return result;
  },
};
