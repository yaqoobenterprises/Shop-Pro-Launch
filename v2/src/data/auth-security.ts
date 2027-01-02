import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppError, appError } from "./supabase";
export async function unenrollTotp(client: SupabaseClient, factorId: string, code: string) {
  const verified = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (verified.error) throw appError(verified.error);
  const result = await client.auth.mfa.unenroll({ factorId });
  if (result.error) throw appError(result.error);
}
export async function changePassword(client: SupabaseClient, current: string, password: string) {
  if (!current) throw new AppError("password", "Enter your current password");
  if (password.length < 8) throw new AppError("password", "Use at least 8 characters");
  const original = await client.auth.getSession();
  if (original.error) throw appError(original.error);
  const user = original.data.session?.user;
  if (!user?.email) throw new AppError("auth", "Sign in again");
  const env = import.meta.env;
  const verifier = createClient(
    env.VITE_SUPABASE_URL,
    env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  // Independent verification cannot replace or downgrade this client's MFA session.
  const checked = await verifier.auth.signInWithPassword({ email: user.email, password: current });
  if (checked.error) throw appError(checked.error);
  try {
    const latest = await client.auth.getSession();
    if (latest.error || latest.data.session?.user.id !== user.id || checked.data.user?.id !== user.id)
      throw new AppError("auth", "Sign in again");
  } finally {
    await verifier.auth.signOut({ scope: "local" });
  }
  const result = await client.auth.updateUser({ current_password: current, password });
  if (result.error) throw appError(result.error);
}
