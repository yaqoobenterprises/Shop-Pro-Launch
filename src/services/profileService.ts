import { UserProfile } from "../types";
import { getSupabaseClient, hasActiveSupabaseSession, isSupabaseConfigured } from "../lib/supabase";
import { sqliteRepository } from "./sqliteRepository";
import { getSecurityPrincipal } from "../lib/security";
import { validAvatarChoice } from "../lib/avatarLibrary";
import { getErrorMessage } from "../lib/authErrors";
import { isPlaceholderProfileName } from "../lib/profileDisplay";

export type ProfileUpdates = {
  full_name?: string;
  avatar_url?: string | null;
};

export async function syncVerifiedAuthProfile(
  client: ReturnType<typeof getSupabaseClient>,
  profile: UserProfile,
  authUser: { email?: string; user_metadata?: Record<string, unknown> },
): Promise<UserProfile> {
  const metadata = authUser.user_metadata;
  const name = metadata?.full_name || metadata?.name;
  const avatar = metadata?.avatar_url || metadata?.picture;
  const updates: Partial<Pick<UserProfile, "full_name" | "avatar_url" | "email">> = {};
  if (typeof name === "string" && name.trim().length <= 80 && !isPlaceholderProfileName(name, authUser.email) &&
      isPlaceholderProfileName(profile.full_name, profile.email)) updates.full_name = name.trim();
  if (typeof avatar === "string" && avatar && profile.avatar_url == null) updates.avatar_url = avatar;
  if (authUser.email && authUser.email !== profile.email) updates.email = authUser.email;
  if (Object.keys(updates).length === 0) return profile;

  try {
    let query = client.from("profiles").update(updates)
      .eq("id", profile.id).eq("organization_id", profile.organization_id).eq("is_active", true);
    if (updates.full_name !== undefined) query = query.eq("full_name", profile.full_name);
    if (updates.avatar_url !== undefined) query = query.is("avatar_url", null);
    if (updates.email !== undefined) query = query.eq("email", profile.email);
    const { data, error } = await query.select("full_name,avatar_url,email").maybeSingle();
    if (error) console.warn("Could not sync verified account metadata.");
    return !error && data ? { ...profile, ...data } : profile;
  } catch {
    console.warn("Could not sync verified account metadata.");
    return profile;
  }
}

export async function saveProfileUpdates(
  user: UserProfile,
  isCloudAccount: boolean,
  updates: ProfileUpdates,
): Promise<{ success: true; user: UserProfile } | { success: false; error: string }> {
  if (updates.avatar_url !== undefined && updates.avatar_url !== user.avatar_url && !validAvatarChoice(updates.avatar_url)) return { success:false,error:"Choose a supported avatar or photo." };
  const cleanName = updates.full_name?.trim();
  if (updates.full_name !== undefined && (!cleanName || cleanName.length > 80)) {
    return { success: false, error: "Enter your name." };
  }

  const cleanUpdates: Partial<Pick<UserProfile, "full_name" | "avatar_url">> = {
    ...(cleanName !== undefined ? { full_name: cleanName } : {}),
    ...(Object.prototype.hasOwnProperty.call(updates, "avatar_url")
      ? { avatar_url: updates.avatar_url || "" }
      : {}),
  };

  try {
    const sameScope=()=>{const principal=getSecurityPrincipal();return principal?.id===user.id&&principal.organizationId===user.organization_id;};
    if(!sameScope()||!user.is_active)throw Error("Sign in again to update your profile.");
    if (isCloudAccount) {
      if (!isSupabaseConfigured() || !(await hasActiveSupabaseSession(user.id))) {
        throw new Error("Your cloud session has expired. Sign in again to update your profile.");
      }
      const client=getSupabaseClient();
      const auth=await client.auth.getUser();
      const assurance=await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if(auth.error||auth.data.user?.id!==user.id||assurance.error||!assurance.data?.currentLevel||(assurance.data.nextLevel==="aal2"&&assurance.data.currentLevel!=="aal2")||!sameScope())throw Error("Verify your session and security before saving.");
      const { data, error } = await client
        .from("profiles")
        .update(cleanUpdates)
        .eq("id", user.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Your profile could not be found in the cloud account.");
    }
    if(!sameScope())throw Error("Your session changed. Sign in again.");
    await sqliteRepository.updateProfile({ id: user.id, ...cleanUpdates });
    return { success: true, user: { ...user, ...cleanUpdates } };
  } catch (error) {
    return { success: false, error: getErrorMessage(error, "Could not update your profile.") };
  }
}
