import { getSupabaseClient } from '../lib/supabase';
import { sqliteRepository } from './sqliteRepository';

/** Acknowledged Auth changes stay successful even if device cache cleanup fails. */
export async function updateCloudPassword(
  profileId: string | undefined, password: string, currentPassword: string | undefined, isCurrent: () => boolean,
): Promise<void> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user || (profileId && data.user.id !== profileId) || !isCurrent()) {
    throw new Error('Your account changed. Sign in again before changing the password.');
  }
  const result = await client.auth.updateUser({
    password,
    ...(currentPassword ? { current_password: currentPassword } : {}),
    data: { ...data.user.user_metadata, password_login_enabled: true },
  });
  if (result.error) throw result.error;
  // Never retain a new cloud password verifier on the device.
  // Removal is scoped to the original profile even if the user signs out now.
  await sqliteRepository.updateProfile({ id: data.user.id, password_hash: null }).catch(() => undefined);
}
