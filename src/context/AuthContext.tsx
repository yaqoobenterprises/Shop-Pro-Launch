import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Organization, UserProfile } from "../types";
import { getSupabaseClient, hasActiveSupabaseSession, isSupabaseConfigured } from "../lib/supabase";
import { activateProfileAfterPinUnlock } from "../lib/authSession";
import { sqliteRepository } from "../services/sqliteRepository";
import { syncEngine } from "../services/syncEngine";
import { getSecurityPrincipal, setSecurityPrincipal } from "../lib/security";
import { setupDemoWorkspace, cleanupDemoWorkspace } from "../services/demoModeService";
import { hashPassword, hashPin, isValidNewPassword, MIN_NEW_PASSWORD_LENGTH, MIN_PIN_LENGTH, verifyPassword, verifyPin } from "../lib/authCredentials";
import { getErrorMessage } from "../lib/authErrors";
import { saveProfileUpdates } from "../services/profileService";

import { loadVerifiedCloudWorkspace } from "../services/cloudWorkspaceService";
import { isExpectedOAuthMessage } from "../lib/oauthMessages";
const ACTIVE_PROFILE_KEY = "yaqoob_active_profile";
const EMPTY_ORGANIZATION: Organization = {
  id: "",
  name: "",
  owner_name: "",
  currency: "PKR",
  currency_symbol: "Rs.",
  country: "Pakistan",
  timezone: "Asia/Karachi",
  region_configured: false,
  business_category: "",
  tax_rate: 0,
  tax_enabled: false,
  invoice_prefix: "YE-",
  next_invoice_number: 1001,
  created_at: "",
};

interface AuthContextType {
  user: UserProfile | null;
  organization: Organization;
  role: UserProfile["role"] | null;
  isSupabaseReady: boolean;
  isCloudAccount: boolean;
  isLoading: boolean;
  isLocked: boolean;
  hasLocalAccount: boolean;
  hasPasswordAccount: boolean;
  hasPinSetup: boolean;
  isPasswordRecovery: boolean;
  unlock: (pin: string) => Promise<boolean>;
  lock: () => void;
  setupPin: (newPin: string) => Promise<{ success: boolean; error?: string }>;
  updatePin: (
    currentPin: string,
    newPin: string,
  ) => Promise<{ success: boolean; error?: string }>;
  updatePassword: (
    newPassword: string,
    currentPassword?: string,
  ) => Promise<{ success: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ success: boolean; error?: string }>;
  updateProfilePhoto: (
    avatarUrl: string,
  ) => Promise<{ success: boolean; error?: string }>;
  updateProfile: (updates: {
    full_name?: string;
    avatar_url?: string | null;
  }) => Promise<{ success: boolean; error?: string }>;
  mfaChallengeRequired: boolean;
  verifyMfaChallenge: (code: string) => Promise<{ success: boolean; error?: string }>;
  cancelMfaChallenge: () => Promise<void>;
  createAccount: (details: {
    shopName: string;
    ownerName: string;
    email: string;
    pin: string;
    confirmPin: string;
    password?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  onboardingCompleted: boolean;
  signIn: (email: string, pass: string) => Promise<{ error?: string }>;
  signUp: (
    email: string,
    pass: string,
    fullName: string,
    orgName: string,
  ) => Promise<{ error?: string; emailConfirmationRequired?: boolean; rateLimitExceeded?: boolean }>;
  signInWithGoogle: () => Promise<{ error?: string; authUrl?: string; pendingPopup?: boolean }>;
  sendPasswordReset: (email: string) => Promise<{ error?: string; message?: string }>;
  completePasswordReset: (newPassword: string) => Promise<{ error?: string }>;
  cancelPasswordReset: () => void;
  resetConnectionAndSession: () => Promise<void>;
  signOut: () => Promise<void>;
  updateOrganization: (org: Partial<Organization>) => void;
  completeOnboarding: (orgData: Partial<Organization>) => void;
  isDemoMode: boolean;
  enterDemoMode: () => Promise<void>;
  exitDemoMode: () => Promise<void>;
  error: string | null;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [organization, setOrganization] =
    useState<Organization>(EMPTY_ORGANIZATION);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserProfile["role"] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLocked, setIsLocked] = useState(true);
  const [hasLocalAccount, setHasLocalAccount] = useState(false);
  const [hasPasswordAccount, setHasPasswordAccount] = useState(false);
  const [isCloudAccount, setIsCloudAccount] = useState(false);
  const [mfaChallengeRequired, setMfaChallengeRequired] = useState(false);
  const [pendingMfaProfileId, setPendingMfaProfileId] = useState<string | null>(null);
  const [hasPinSetup, setHasPinSetup] = useState(false);
  const [localAccount, setLocalAccount] =
    useState<Awaited<ReturnType<typeof sqliteRepository.getLocalAuthAccount>>>(
      null,
    );
  const [error, setError] = useState<string | null>(null);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    return typeof window !== "undefined" && localStorage.getItem("yaqoob_demo_mode") === "true";
  });
  const isSupabaseReady = isSupabaseConfigured();
  const oauthPopupRef = useRef<Window | null>(null);
  const activationEpoch = useRef(0);
  const pendingActivation = useRef<{ id: string; promise: Promise<"ready" | "mfa_required" | "failed"> } | null>(null);
  const clearLocalSession = useCallback(() => {
    ++activationEpoch.current;
    pendingActivation.current = null;
    setSecurityPrincipal(null);
    setUser(null); setRole(null); setOrganization(EMPTY_ORGANIZATION);
    setIsCloudAccount(false); setIsLocked(true); setIsLoading(false);
    setLocalAccount(null); setHasLocalAccount(false); setHasPasswordAccount(false); setHasPinSetup(false);
    setMfaChallengeRequired(false); setPendingMfaProfileId(null);
    if (typeof window !== "undefined") {
      localStorage.setItem("yaqoob_signed_out", "true");
      localStorage.removeItem(ACTIVE_PROFILE_KEY);
    }
  }, []);

  const activateSupabaseSessionRef = useRef<
    ((profileId: string) => Promise<"ready" | "mfa_required" | "failed">) | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    const epochCounter = activationEpoch;
    const activateSession = (profileId: string) =>
      activateSupabaseSessionRef.current?.(profileId) ?? Promise.resolve("failed" as const);

    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      if (
        hash.includes("type=recovery") ||
        search.includes("type=recovery") ||
        hash.includes("type=invite")
      ) {
        setIsPasswordRecovery(true);
      }
    }

    async function initialize() {
      const initializationEpoch = activationEpoch.current;
      setIsLoading(true);
      setSecurityPrincipal(null);
      try {
        if (typeof window !== "undefined" && localStorage.getItem("yaqoob_demo_mode") === "true") {
          const { organization: demoOrg, profile: demoProfile } = await setupDemoWorkspace();
          if (!cancelled) {
            setIsDemoMode(true);
            activate(demoProfile, demoOrg);
            setHasLocalAccount(true);
            setHasPasswordAccount(true);
            setHasPinSetup(false);
            setIsLocked(false);
            setIsLoading(false);
            return;
          }
        }

        await sqliteRepository.migrateLegacyLocalStorage();

        const isExplicitlySignedOut =
          typeof window !== "undefined" &&
          localStorage.getItem("yaqoob_signed_out") === "true";

        const activeProfileId =
          typeof window !== "undefined" ?
            localStorage.getItem(ACTIVE_PROFILE_KEY) || undefined
          : undefined;

        // If user explicitly signed out and didn't select an active profile, don't auto-login first account
        const account =
          isExplicitlySignedOut && !activeProfileId ?
            null
          : await sqliteRepository.getLocalAuthAccount(activeProfileId);

        if (cancelled || initializationEpoch !== activationEpoch.current) return;
        setLocalAccount(account);
        setHasLocalAccount(Boolean(account));
        setHasPinSetup(Boolean(account?.pin_hash));

        if (account && !isSupabaseConfigured()) {
          const [localOrg, profile] = await Promise.all([
            sqliteRepository.getOrganization(account.organization_id),
            sqliteRepository.getSessionProfile(account.profile_id),
          ]);
          if (localOrg) setOrganization(localOrg);
          if (profile) {
            setHasPasswordAccount(Boolean(profile.password_hash));
            if (localOrg && !account.pin_hash) {
              activate(profile, localOrg);
            } else {
              setUser(profile);
              setRole(profile.role);
              setIsLocked(Boolean(account.pin_hash));
            }
          }
        }

        if (account && !isSupabaseConfigured() && (typeof navigator === "undefined" || navigator.onLine))
          syncEngine.syncNow().catch(() => {});

        if (isSupabaseConfigured()) {
          const sessionResult = await getSupabaseClient().auth.getSession();
          if (!cancelled && initializationEpoch === activationEpoch.current && sessionResult.data.session?.user.id) {
            if (typeof window !== "undefined") {
              localStorage.removeItem("yaqoob_signed_out");
            }
            await activateSession(sessionResult.data.session.user.id);
          }
        }
      } catch (initializationError) {
        console.warn("Auth initialization warning:", initializationError);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void initialize();

    let authSubscription: { unsubscribe: () => void } | null = null;
    if (isSupabaseConfigured()) {
      const { data } = getSupabaseClient().auth.onAuthStateChange(
        (event, session) => {
          if (cancelled) return;
          if (event === "SIGNED_OUT") { clearLocalSession(); return; }
          if (event === "PASSWORD_RECOVERY") { setIsPasswordRecovery(true); return; }
          if (session?.user?.id && ["SIGNED_IN", "USER_UPDATED", "TOKEN_REFRESHED", "INITIAL_SESSION"].includes(event)) {
            // Auth callbacks must finish before calling auth/database methods again.
            const scheduledEpoch = activationEpoch.current;
            setTimeout(() => {
              if (!cancelled && scheduledEpoch === activationEpoch.current) void activateSession(session.user.id);
            }, 0);
          }
        },
      );
      authSubscription = data.subscription;
    }

    const handleAuthMessage = async (event: MessageEvent) => {
      if (!isExpectedOAuthMessage(event, window.location.origin, oauthPopupRef.current)) return;
      oauthPopupRef.current = null;
      if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
        if (isSupabaseConfigured()) {
          try {
            if (event.data.accessToken && event.data.refreshToken) {
              const { data } = await getSupabaseClient().auth.setSession({
                access_token: event.data.accessToken,
                refresh_token: event.data.refreshToken,
              });
              if (data?.session?.user?.id) {
                if (typeof window !== "undefined") {
                  localStorage.removeItem("yaqoob_signed_out");
                }
                await activateSession(data.session.user.id);
                return;
              }
            }

            const sessionResult = await getSupabaseClient().auth.getSession();
            if (!cancelled && sessionResult.data.session?.user.id) {
              if (typeof window !== "undefined") {
                localStorage.removeItem("yaqoob_signed_out");
              }
              await activateSession(sessionResult.data.session.user.id);
            }
          } catch (e) {
            console.warn("OAuth session handling warning:", e);
          }
        }
      } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
        const desc = event.data.errorDescription || "";
        const code = event.data.errorCode || event.data.error || "";
        if (
          code === "403" ||
          code === "access_denied" ||
          desc.toLowerCase().includes("access_denied")
        ) {
          setError(
            "Google sign-in is not available for this account yet. The app owner needs to finish Google OAuth access setup.",
          );
        } else if (
          desc.toLowerCase().includes("redirect_uri_mismatch") ||
          code === "redirect_uri_mismatch"
        ) {
          setError(
            "Google Sign-In configuration mismatch: The current application redirect URI is not listed under Authorized Redirect URIs in your Google Cloud Console OAuth Client credentials.",
          );
        } else {
          setError(desc || "Google authentication was cancelled or encountered an error.");
        }
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("message", handleAuthMessage);
    }

    return () => {
      cancelled = true;
      ++epochCounter.current;
      pendingActivation.current = null;
      authSubscription?.unsubscribe();
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handleAuthMessage);
      }
    };
  }, [isSupabaseReady, clearLocalSession]);

  const activate = (profile: UserProfile, org: Organization, cloudAccount = false) => {
    setOrganization(org);
    setUser(profile);
    setIsCloudAccount(cloudAccount);
    setRole(profile.role);
    setSecurityPrincipal(profile);
    setIsLocked(false);
    if (typeof window !== "undefined") {
      localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
      localStorage.removeItem("yaqoob_signed_out");
    }
  };

  const activateSupabaseSession = (profileId: string): Promise<"ready" | "mfa_required" | "failed"> => {
    if (pendingActivation.current?.id === profileId) return pendingActivation.current.promise;
    const epoch = ++activationEpoch.current;
    const current = () => activationEpoch.current === epoch;
    setSecurityPrincipal(null);
    setUser(null); setRole(null); setIsLocked(true); setIsCloudAccount(false);
    const promise = (async (): Promise<"ready" | "mfa_required" | "failed"> => {
      try {
        const client = getSupabaseClient();
        const { data, error: userError } = await client.auth.getUser();
        if (!current()) return "failed";
        if (userError || !data.user || data.user.id !== profileId) {
          throw new Error("Your cloud identity could not be verified. Sign in again.");
        }
        const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!current()) return "failed";
        if (assuranceError) throw assuranceError;
        if (assurance.currentLevel === "aal1" && assurance.nextLevel === "aal2") {
          setPendingMfaProfileId(profileId); setMfaChallengeRequired(true);
          return "mfa_required";
        }
        const { profile, organization: verifiedOrganization } = await loadVerifiedCloudWorkspace(client, data.user);
        if (!current()) return "failed";
        const previousAccount = await sqliteRepository.getLocalAuthAccount(profile.id);
        if (!current()) return "failed";
        // Cache verified display data only. Never provision membership from this cache.
        await sqliteRepository.cacheVerifiedCloudIdentity(verifiedOrganization, profile);
        if (!current()) return "failed";
        await sqliteRepository.upsertLocalAuthAccount(verifiedOrganization.id, profile.id,
          previousAccount?.pin_hash || "", previousAccount?.pin_salt || "");
        if (!current()) return "failed";
        const account = await sqliteRepository.getLocalAuthAccount(profile.id);
        if (!current()) return "failed";
        setLocalAccount(account); setHasLocalAccount(Boolean(account)); setHasPinSetup(Boolean(account?.pin_hash));
        setMfaChallengeRequired(false); setPendingMfaProfileId(null); setError(null);
        activate(profile, verifiedOrganization, true);
        setHasPasswordAccount(data.user.identities?.some(identity => identity.provider === "email") === true);
        return "ready";
      } catch (activationError) {
        if (current()) {
          setSecurityPrincipal(null); setUser(null); setRole(null); setOrganization(EMPTY_ORGANIZATION);
          setIsCloudAccount(false); setIsLocked(true);
          setError(getErrorMessage(activationError, "Your shop access could not be verified. Reconnect and sign in again."));
        }
        return "failed";
      }
    })().finally(() => {
      if (current()) pendingActivation.current = null;
    });
    pendingActivation.current = { id: profileId, promise };
    return promise;
  };
  activateSupabaseSessionRef.current = activateSupabaseSession;

  const unlock = async (enteredPin: string): Promise<boolean> => {
    if (!localAccount || enteredPin.length < MIN_PIN_LENGTH) return false;
    if (!(await verifyPin(enteredPin, localAccount.pin_hash, localAccount.pin_salt))) return false;
    const [org, profile] = await Promise.all([
      sqliteRepository.getOrganization(localAccount.organization_id),
      sqliteRepository.getSessionProfile(localAccount.profile_id),
    ]);
    if (!org || !profile || !profile.is_active) return false;
    if (isSupabaseReady) return (await activateSupabaseSession(profile.id)) === "ready";
    return activateProfileAfterPinUnlock(profile, org, hasActiveSupabaseSession, activateSupabaseSession, activate);
  };

  const lock = () => {
    if (!hasPinSetup) return;
    setIsLocked(true);
    setSecurityPrincipal(null);
  };

  const createAccount = async (_details: { shopName: string; ownerName: string; email: string; pin: string; confirmPin: string; password?: string }) => ({
    success: false,
    error: "Shop Pro is invitation-only. Ask the Yaqoob Enterprises owner for access.",
  });

  const setupPin = async (
    newPin: string,
  ): Promise<{ success: boolean; error?: string }> => {
    const pin = newPin.trim();
    if (pin.length < MIN_PIN_LENGTH) {
      return { success: false, error: "PIN must be at least 4 digits." };
    }
    const currentProfileId =
      user?.id ||
      (typeof window !== "undefined" ?
        localStorage.getItem(ACTIVE_PROFILE_KEY) || undefined
      : undefined);
    const targetOrgId =
      organization.id ||
      (await sqliteRepository.getLocalAuthAccount(currentProfileId))
        ?.organization_id;
    if (!currentProfileId || !targetOrgId) {
      return { success: false, error: "Active account session required." };
    }

    try {
      const credential = await hashPin(pin);
      await sqliteRepository.upsertLocalAuthAccount(
        targetOrgId,
        currentProfileId,
        credential.hash,
        credential.salt,
      );
      const refreshed =
        await sqliteRepository.getLocalAuthAccount(currentProfileId);
      setLocalAccount(refreshed);
      setHasLocalAccount(true);
      setHasPinSetup(true);
      setIsLocked(false);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || "Could not set PIN." };
    }
  };

  const updatePin = async (currentPin: string, newPin: string) => {
    if (!localAccount) {
      return setupPin(newPin);
    }
    const cleanPin = newPin.trim();
    if (cleanPin.length < MIN_PIN_LENGTH) {
      return {
        success: false,
        error: "New PIN must be at least 4 characters.",
      };
    }
    if (
      !(await verifyPin(
        currentPin.trim(),
        localAccount.pin_hash,
        localAccount.pin_salt,
      ))
    ) {
      return { success: false, error: "Current PIN is incorrect." };
    }
    const credential = await hashPin(cleanPin);
    await sqliteRepository.updateLocalAuthAccount(
      localAccount.id,
      credential.hash,
      credential.salt,
    );
    setLocalAccount({
      ...localAccount,
      pin_hash: credential.hash,
      pin_salt: credential.salt,
    });
    setHasPinSetup(true);
    return { success: true };
  };

  const updatePassword = async (
    newPassword: string,
    currentPassword?: string,
  ): Promise<{ success: boolean; error?: string }> => {
    const nextPassword = newPassword;
    if (!isValidNewPassword(nextPassword)) {
      return {
        success: false,
        error: `Password must be at least ${MIN_NEW_PASSWORD_LENGTH} characters.`,
      };
    }

    try {
      if (isCloudAccount) {
        const client = getSupabaseClient();
        const { data: authUserData, error: authUserError } = await client.auth.getUser();
        if (authUserError || !authUserData.user) {
          return { success: false, error: authUserError?.message || "Sign in again to update your password." };
        }
        const actorId = authUserData.user.id;
        if (getSecurityPrincipal()?.id !== actorId) return { success: false, error: 'Account changed. Reopen Security settings before updating your password.' };
        const { error: supaErr } = await client.auth.updateUser({
          password: nextPassword,
          ...(currentPassword ? { current_password: currentPassword } : {}),
          data: {
            ...(authUserData.user.user_metadata || {}),
            password_login_enabled: true,
          },
        });
        if (supaErr) {
          return { success: false, error: supaErr.message };
        }
        if (getSecurityPrincipal()?.id === actorId) setHasPasswordAccount(true);
        setUser((previous) => previous?.id === actorId ? { ...previous, password_hash: '' } : previous);
        try { await sqliteRepository.updateProfile({ id: actorId, password_hash: '' }); }
        catch { console.warn('Cloud password updated; the stale local password verifier could not be cleared.'); }
        return { success: true };
      }
      if (user) {
        const newHash = await hashPassword(nextPassword);
        await sqliteRepository.updateProfile({
          id: user.id,
          password_hash: newHash,
        });
        setUser((prev) => (prev ? { ...prev, password_hash: newHash } : null));
        setHasPasswordAccount(true);
      }
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || "Could not update password.",
      };
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string,
  ): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: "Sign in to change your password." };
    if (!currentPassword) {
      return { success: false, error: "Enter your current password." };
    }

    try {
      if (isCloudAccount) {
        return updatePassword(newPassword, currentPassword);
      } else {
        const profile = await sqliteRepository.getSessionProfile(user.id);
        if (
          !profile?.password_hash ||
          !(await verifyPassword(currentPassword, profile.password_hash))
        ) {
          return { success: false, error: "Current password is incorrect." };
        }
      }

      return updatePassword(newPassword);
    } catch (err) {
      return {
        success: false,
        error: getErrorMessage(err, "Could not verify your current password."),
      };
    }
  };

  const updateProfilePhoto = async (
    avatarUrl: string,
  ): Promise<{ success: boolean; error?: string }> => {
    return updateProfile({ avatar_url: avatarUrl });
  };

  const updateProfile = async (updates: {
    full_name?: string;
    avatar_url?: string | null;
  }): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: "No active user session." };
    const result = await saveProfileUpdates(user, isCloudAccount, updates);
    if (!result.success) return result;
    setUser(result.user);
    setSecurityPrincipal(result.user);
    return { success: true };
  };

  const updateOrganization = (orgData: Partial<Organization>) => {
    const updated = {
      ...organization,
      ...orgData,
      updated_at: new Date().toISOString(),
    };
    void sqliteRepository.updateOrganization(updated);
    setOrganization(updated);
    if (
      user &&
      (Object.prototype.hasOwnProperty.call(orgData, "owner_name") ||
        Object.prototype.hasOwnProperty.call(orgData, "email"))
    ) {
      const updatedUser = {
        ...user,
        ...(Object.prototype.hasOwnProperty.call(orgData, "owner_name")
          ? { full_name: updated.owner_name }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(orgData, "email")
          ? { email: updated.email || user.email }
          : {}),
      };
      setUser(updatedUser);
      setSecurityPrincipal(updatedUser);
    }
  };

  const completeOnboarding = (orgData: Partial<Organization>) => {
    updateOrganization(orgData);
    setOnboardingCompleted(true);
  };

  const signIn = async (
    email: string,
    pass: string,
  ): Promise<{ error?: string }> => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !pass)
      return { error: "Please enter your email and password." };

    if (isSupabaseReady) {
      try {
        const response = await getSupabaseClient().auth.signInWithPassword({
          email: normalizedEmail,
          password: pass,
        });

        if (response.error) {
          const msg = response.error.message.toLowerCase();
          if (
            msg.includes("failed to fetch") ||
            msg.includes("network") ||
            msg.includes("timeout")
          ) {
            console.warn("Supabase unreachable during signIn, trying offline account...");
          } else if (
            msg.includes("invalid login credentials") ||
            msg.includes("invalid grant")
          ) {
            return {
              error: "Invalid email or password. Please verify your credentials.",
            };
          } else if (msg.includes("email not confirmed")) {
            return { error: "Confirm your email before signing in. Ask the owner to check your invitation if needed." };
          } else if (
            msg.includes("too many requests") ||
            msg.includes("rate limit")
          ) {
            return {
              error:
                "Too many sign-in attempts. Please wait a moment before trying again.",
            };
          } else {
            return { error: response.error.message };
          }
        } else if (response.data.user) {
          if (typeof window !== "undefined") {
            localStorage.removeItem("yaqoob_signed_out");
          }
          const activated = await activateSupabaseSession(
            response.data.user.id,
          );
          if (activated === "ready" || activated === "mfa_required") return {};
          return {
            error:
              "Authentication succeeded, but failed to load workspace. Please refresh.",
          };
        }
      } catch (networkErr: any) {
        console.warn("Supabase network error during signIn:", networkErr);
      }
    }

    if (isSupabaseReady) return { error: "Cloud sign-in could not be completed. Reconnect and try again; your saved drafts are preserved." };

    // Offline / Local SQLite account fallback
    let profile =
      await sqliteRepository.findLocalProfileByEmail(normalizedEmail);
    if (!profile) {
      const storageProfile =
        (await import("../services/storageEngine")).StorageEngine.findLocalProfileByEmail(normalizedEmail);
      if (storageProfile && storageProfile.password_hash) {
        profile = storageProfile;
      }
    }
    let account =
      profile ? await sqliteRepository.getLocalAuthAccount(profile.id) : null;
    if (
      !profile ||
      !profile.password_hash ||
      !(await verifyPassword(pass, profile.password_hash))
    ) {
      return {
        error: "Invalid email or password. Please try again.",
      };
    }
    if (!account && profile) {
      try {
        await sqliteRepository.upsertLocalAuthAccount(
          profile.organization_id,
          profile.id,
          "",
          "",
        );
        account = await sqliteRepository.getLocalAuthAccount(profile.id);
      } catch {
        console.warn("Could not restore the local authentication account.");
      }
    }
    const org =
      (await sqliteRepository.getOrganization(profile.organization_id)) ||
      (await import("../services/storageEngine")).StorageEngine.getOrganization(profile.organization_id);
    if (!org || !profile.is_active)
      return { error: "This account is no longer active." };

    if (typeof window !== "undefined") {
      localStorage.removeItem("yaqoob_signed_out");
    }
    setLocalAccount(account);
    setHasLocalAccount(true);
    setHasPasswordAccount(true);
    setHasPinSetup(Boolean(account?.pin_hash));
    activate(profile, org);
    return {};
  };

  const signUp = async (_email: string, _pass: string, _fullName: string, _orgName: string) => ({
    error: "Shop Pro is invitation-only. Ask the Yaqoob Enterprises owner for access.",
  });

  const signInWithGoogle = async (): Promise<{
    error?: string;
    authUrl?: string;
    pendingPopup?: boolean;
  }> => {
    if (!isSupabaseReady) {
      return {
        error:
          "Google sign-in requires an active Supabase cloud connection. Please configure Supabase or sign in with email and password.",
      };
    }

    const redirectUrl =
      typeof window !== "undefined" ?
        `${window.location.origin}${window.location.pathname}`
      : "";
    const isInIframe =
      typeof window !== "undefined" && window.self !== window.top;

    try {
      const response = await getSupabaseClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: isInIframe,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });

      if (response.error) {
        const msg = response.error.message.toLowerCase();
        if (
          msg.includes("provider is not enabled") ||
          msg.includes("unsupported provider")
        ) {
          return {
            error:
              "Google provider is not enabled in your Supabase project. Please enable Google in Supabase Dashboard -> Authentication -> Providers.",
          };
        }
        return {
          error: response.error.message || "Failed to initiate Google sign-in.",
        };
      }

      if (isInIframe && response.data?.url) {
        const popup = window.open(
          response.data.url,
          "google_oauth_popup",
          "width=520,height=650,left=200,top=100,menubar=no,toolbar=no,location=no,status=no",
        );
        oauthPopupRef.current = popup;
        if (!popup || popup.closed || typeof popup.closed === "undefined") {
          return {
            error:
              "Popup was blocked by your browser. Please allow popups or use the direct link below.",
            authUrl: response.data.url,
          };
        }
        return { pendingPopup: true, authUrl: response.data.url };
      }

      if (response.data?.url && !isInIframe) {
        if (typeof window !== "undefined") {
          window.location.assign(response.data.url);
        }
        return { authUrl: response.data.url };
      }

      return {};
    } catch (err: any) {
      return {
        error: err?.message || "Google sign-in could not be initiated.",
      };
    }
  };

  const resetConnectionAndSession = async () => {
    try {
      if (isSupabaseReady) {
        const { error: signOutError } = await getSupabaseClient().auth.signOut({
          scope: "local",
        });
        if (signOutError) {
          console.warn("Could not sign out from Supabase before clearing the local session.");
        }
      }
    } catch {
      console.warn("Could not sign out from Supabase before clearing the local session.");
    }
    if (typeof window !== "undefined") {
      try {
        clearLocalSession();
        localStorage.removeItem("yaqoob_demo_mode");
      } catch {
        console.warn("Could not clear browser storage before reloading.");
      }
      window.location.href = window.location.pathname;
    }
  };

  const sendPasswordReset = async (
    email: string,
  ): Promise<{ error?: string; message?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return { error: "Please enter your email address first." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { error: "Please enter a valid email address." };
    }
    if (!isSupabaseReady)
      return {
        error: "Password reset requires an active Supabase cloud connection.",
      };

    const redirectUrl = `${window.location.origin}${window.location.pathname}`;
    const response = await getSupabaseClient().auth.resetPasswordForEmail(
      cleanEmail,
      { redirectTo: redirectUrl },
    );

    if (response.error) {
      return {
        error: response.error.message || "Could not send password reset email.",
      };
    }
    return {
      message: `Password reset instructions have been sent to ${cleanEmail}. Please check your inbox.`,
    };
  };

  const completePasswordReset = async (
    newPassword: string,
  ): Promise<{ error?: string }> => {
    const nextPassword = newPassword;
    if (!isValidNewPassword(nextPassword)) {
      return { error: `Password must be at least ${MIN_NEW_PASSWORD_LENGTH} characters long.` };
    }
    try {
      const { error: supaErr } = await getSupabaseClient().auth.updateUser({
        password: nextPassword,
      });
      if (supaErr) {
        return { error: supaErr.message };
      }
      setIsPasswordRecovery(false);
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", window.location.pathname);
      }
      return {};
    } catch (e: any) {
      return {
        error: e?.message || "Failed to update password. Please try again.",
      };
    }
  };

  const cancelPasswordReset = () => {
    setIsPasswordRecovery(false);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  };

  const signOut = async () => {
    clearLocalSession();
    if (isSupabaseReady) await getSupabaseClient().auth.signOut().catch(() => {});
  };

  const verifyMfaChallenge = async (code: string): Promise<{ success: boolean; error?: string }> => {
    const cleanCode = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      return { success: false, error: "Enter the 6-digit code from your authenticator app." };
    }
    if (!pendingMfaProfileId) {
      return { success: false, error: "Your sign-in session expired. Sign in again." };
    }
    try {
      const client = getSupabaseClient();
      const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const factor = factors.totp.find((item) => item.status === "verified");
      if (!factor) throw new Error("No verified authenticator app is linked to this account.");
      const { error: verifyError } = await client.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: cleanCode,
      });
      if (verifyError) throw verifyError;
      const profileId = pendingMfaProfileId;
      const status = await activateSupabaseSession(profileId);
      if (status !== "ready") throw new Error("The second factor was accepted, but the workspace could not be loaded. Refresh and try again.");
      return { success: true };
    } catch (err) {
      return { success: false, error: getErrorMessage(err, "Could not verify the authenticator code.") };
    }
  };

  const cancelMfaChallenge = signOut;

  const enterDemoMode = async () => {
    setIsLoading(true);
    try {
      const { organization: demoOrg, profile: demoProfile } = await setupDemoWorkspace();
      setIsDemoMode(true);
      activate(demoProfile, demoOrg);
      setHasLocalAccount(true);
      setHasPasswordAccount(true);
      setHasPinSetup(false);
      setIsLocked(false);
      if (typeof window !== "undefined") {
        localStorage.setItem("yaqoob_demo_mode", "true");
        localStorage.removeItem("yaqoob_signed_out");
      }
    } catch (err) {
      console.error("Failed to enter demo mode:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const exitDemoMode = async () => {
    setIsLoading(true);
    try {
      await cleanupDemoWorkspace();
      setIsDemoMode(false);
      await signOut();
    } catch (err) {
      console.error("Failed to exit demo mode:", err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        role,
        isSupabaseReady,
        isCloudAccount,
        isLoading,
        isLocked,
        hasLocalAccount,
        hasPasswordAccount,
        hasPinSetup,
        isPasswordRecovery,
        unlock,
        lock,
        setupPin,
        updatePin,
        updatePassword,
        changePassword,
        updateProfilePhoto,
        updateProfile,
        mfaChallengeRequired,
        verifyMfaChallenge,
        cancelMfaChallenge,
        createAccount,
        onboardingCompleted,
        signIn,
        signUp,
        signInWithGoogle,
        sendPasswordReset,
        completePasswordReset,
        cancelPasswordReset,
        resetConnectionAndSession,
        signOut,
        updateOrganization,
        completeOnboarding,
        isDemoMode,
        enterDemoMode,
        exitDemoMode,
        error,
        clearError: () => setError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
