import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), updateUser: vi.fn(), updateProfile: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({ getSupabaseClient: () => ({ auth: mocks }) }));
vi.mock('../src/services/sqliteRepository', () => ({ sqliteRepository: { updateProfile: mocks.updateProfile } }));
import { updateCloudPassword } from '../src/services/cloudCredentialService';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'owner', user_metadata: { name: 'Owner' } } }, error: null });
  mocks.updateUser.mockResolvedValue({ error: null });
  mocks.updateProfile.mockResolvedValue(undefined);
});
describe('cloud credential outcomes', () => {
  it('preserves exact passwords and removes the old local verifier', async () => {
    await updateCloudPassword('owner', ' password with spaces ', ' old password ', () => true);
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: ' password with spaces ', current_password: ' old password ',
      data: { name: 'Owner', password_login_enabled: true } });
    expect(mocks.updateProfile).toHaveBeenCalledWith({ id: 'owner', password_hash: null });
  });
  it('preserves acknowledged remote success when device storage fails', async () => {
    mocks.updateProfile.mockRejectedValue(new Error('Device quota exceeded'));
    await expect(updateCloudPassword('owner', 'new password', undefined, () => true)).resolves.toBeUndefined();
  });
  it('does not change credentials after an identity switch during verification', async () => {
    await expect(updateCloudPassword('owner', 'new password', undefined, () => false)).rejects.toThrow(/account changed/);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it('rejects a different authenticated account', async () => {
    await expect(updateCloudPassword('someone-else', 'new password', undefined, () => true)).rejects.toThrow(/account changed/);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it('keeps a provider rejection a failure without clearing the verifier', async () => {
    mocks.updateUser.mockResolvedValue({ error: new Error('Current password is incorrect') });
    await expect(updateCloudPassword('owner', 'new password', 'wrong', () => true)).rejects.toThrow(/incorrect/);
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });
});
