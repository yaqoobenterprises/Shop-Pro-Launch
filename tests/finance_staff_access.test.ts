// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, FINANCE_SHOP, financeDatabase, OTHER_SHOP, OWNER } from './fixtures/financeDatabase';
describe('owner-managed internal staff access', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); });
  afterEach(async () => { await f?.close(); });
  it('requires owner MFA and rejects last-owner removal and stale access edits', async () => {
    await f.identity(CASHIER); await expect(f.rpc('finance_staff_list', [])).rejects.toThrow(/permission/);
    await f.identity(OWNER, 'aal1'); await expect(f.rpc('finance_staff_list', [])).rejects.toThrow(/MFA/);
    await f.identity();
    await expect(f.rpc('finance_staff_access', [OWNER, 'CASHIER', true, 1, 'Test'])).rejects.toThrow(/at least one/);
    const changed = await f.rpc('finance_staff_access', [CASHIER, 'MANAGER', true, 1, 'Handles suppliers']);
    expect(changed.version).toBe(2);
    await expect(f.rpc('finance_staff_access', [CASHIER, 'CASHIER', false, 1, 'Stale request'])).rejects.toThrow(/reload/);
    expect((await f.admin('SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2', [FINANCE_SHOP, CASHIER]))[0].role).toBe('MANAGER');
  });
  it('binds invitations to an exact email and tenant and makes completion idempotent', async () => {
    const request = crypto.randomUUID(), user = crypto.randomUUID();
    const invite = await f.rpc('finance_staff_prepare', [request, ' Staff@Example.invalid ', 'Shop staff', 'CASHIER']);
    expect(invite.state).toBe('RESERVED'); expect(invite.email).toBe('staff@example.invalid');
    await expect(f.rpc('finance_staff_prepare', [request, 'other@example.invalid', 'Other', 'MANAGER'])).rejects.toThrow(/another request/);
    await f.admin('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,NULL)', [user, 'wrong@example.invalid']);
    await expect(f.rpc('finance_staff_finish', [request, user])).rejects.toThrow(/does not match/);
    await f.admin('UPDATE auth.users SET email=$1 WHERE id=$2', ['staff@example.invalid', user]);
    const completed = await f.rpc('finance_staff_finish', [request, user]);
    expect(await f.rpc('finance_staff_finish', [request, user])).toEqual(completed);
    expect((await f.admin('SELECT role,is_active FROM organization_members WHERE user_id=$1', [user]))[0]).toEqual({ role: 'CASHIER', is_active: true });
    const foreign = crypto.randomUUID(); await f.admin('INSERT INTO auth.users(id,email) VALUES($1,$2)', [foreign, 'foreign@example.invalid']);
    await f.admin('INSERT INTO profiles(id,organization_id) VALUES($1,$2)', [foreign, OTHER_SHOP]);
    await expect(f.rpc('finance_staff_prepare', [crypto.randomUUID(), 'foreign@example.invalid', 'Foreign', 'CASHIER'])).rejects.toThrow(/cannot be reassigned/);
  });
});
