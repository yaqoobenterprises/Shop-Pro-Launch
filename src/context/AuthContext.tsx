import { cashbookRpc } from "../services/cashbookRpc";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { Organization, UserProfile } from "../types";
import { getSupabaseClient, hasActiveSupabaseSession, isSupabaseConfigured } from "../lib/supabase";
import { activateProfileAfterPinUnlock } from "../lib/authSession";
import { sqliteRepository } from "../services/sqliteRepository";
import { syncEngine } from "../services/syncEngine";
import { getSecurityPrincipal, setSecurityPrincipal } from "../lib/security";
import { isTransientReadError } from "../lib/readTransport";
import { setupDemoWorkspace, cleanupDemoWorkspace, resumeDemoWorkspace } from "../services/demoModeService";
import { hashPassword, hashPin, MIN_PIN_LENGTH, verifyPassword, verifyPin } from "../lib/authCredentials";
import { getErrorMessage } from "../lib/authErrors";
import { saveProfileUpdates, syncVerifiedAuthProfile } from "../services/profileService";
import { saveBusinessFields, type BusinessFields } from "../services/businessProfileService";
import { BusinessIdentityContext } from "./BusinessIdentityContext";
import { updateCloudPassword } from "../services/cloudCredentialService";

import { isExpectedOAuthMessage } from "../lib/oauthMessages";
const VERIFIED_WORKSPACE = "shop-pro:verified-device-workspace";
const activeIdentity = (profile: UserProfile) => JSON.stringify([profile.id, profile.organization_id, profile.role]);
const verifiedOffline = (profile: UserProfile) => !navigator.onLine && profile.is_active && localStorage.getItem(VERIFIED_WORKSPACE) === activeIdentity(profile);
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
  sessionRestoreFailed: boolean;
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
  saveBusinessProfile: (fields: BusinessFields) => Promise<{success:boolean;error?:string;warning?:string}>;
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
  const [sessionRestoreFailed, setSessionRestoreFailed] = useState(false);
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
  const activation = useRef(0);
  const deviceLocked = useRef(false);
  const activating = useRef<{ id: string; result: Promise<"ready" | "mfa_required" | "failed"> } | null>(null);
  const activateSupabaseSessionRef = useRef<
    ((profileId: string) => Promise<"ready" | "mfa_required" | "failed">) | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    let startupCredentialsReady = false;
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
      setIsLoading(true);
      setSecurityPrincipal(null);
      try {
        if (typeof window !== "undefined" && localStorage.getItem("yaqoob_demo_mode") === "true") {
          const { organization: demoOrg, profile: demoProfile } = await resumeDemoWorkspace();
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

        const isExplicitlySignedOut =
          typeof window !== "undefined" &&
          localStorage.getItem("yaqoob_signed_out") === "true";

        const activeProfileId =
          typeof window !== "undefined" ?
            localStorage.getItem(ACTIVE_PROFILE_KEY) || undefined
          : undefined;

        // Restore the SDK session before touching the optional device cache.
        let restoredUserId: string | undefined;
        if (isSupabaseReady && !isExplicitlySignedOut && navigator.onLine) {
          const { data, error: sessionError } = await getSupabaseClient().auth.getSession();
          if (cancelled) return;
          if (sessionError && isTransientReadError(sessionError)) throw sessionError;
          if (!sessionError) restoredUserId = data.session?.user.id;
        }
        try {
          await sqliteRepository.migrateLegacyLocalStorage();
        } catch (cacheError) {
          if (!restoredUserId) throw cacheError;
          // A legacy migration failure must not discard a valid cloud session.
          // Still read the matching PIN record; if that fails, stop safely and offer retry.
          console.warn("Device cache migration warning:", cacheError);
        }
        if (cancelled) return;
        const account = isExplicitlySignedOut ? null
          : await sqliteRepository.getLocalAuthAccount(restoredUserId || activeProfileId);

        if (cancelled) return;
        setLocalAccount(account);
        setHasLocalAccount(Boolean(account));
        setHasPinSetup(Boolean(account?.pin_hash));
        deviceLocked.current = Boolean((restoredUserId || activeProfileId) && account?.pin_hash);
        startupCredentialsReady = true;

        if (account && !restoredUserId) {
          const [localOrg, profile] = await Promise.all([
            sqliteRepository.getOrganization(account.organization_id),
            sqliteRepository.getSessionProfile(account.profile_id),
          ]);
          if (localOrg && profile?.is_active && (!isSupabaseReady || verifiedOffline(profile))) {
            setOrganization(localOrg);
            setHasPasswordAccount(Boolean(profile.password_hash));
            if (localOrg && !account.pin_hash) {
              activate(profile, localOrg);
            } else {
              deviceLocked.current = Boolean(account.pin_hash);
              setUser(profile);
              setRole(profile.role);
              setIsLocked(Boolean(account.pin_hash));
            }
          }
        }

        if (account && (typeof navigator === "undefined" || navigator.onLine))
          syncEngine.syncNow().catch(() => {});

        if (!cancelled && restoredUserId && navigator.onLine && localStorage.getItem("yaqoob_signed_out") !== "true") {
          const status = await activateSession(restoredUserId);
          if (!cancelled && status === "failed" && localStorage.getItem("yaqoob_signed_out") !== "true") setSessionRestoreFailed(true);
        }
      } catch (initializationError) {
        console.warn("Auth initialization warning:", initializationError);
        if (!cancelled) setSessionRestoreFailed(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void initialize();

    let authSubscription: { unsubscribe: () => void } | null = null;
    if (isSupabaseConfigured()) {
      const { data } = getSupabaseClient().auth.onAuthStateChange(
        (event, session) => {
          if (event === "PASSWORD_RECOVERY") { setIsPasswordRecovery(true); return; }
          if (cancelled || localStorage.getItem("yaqoob_demo_mode") === "true") return;
          if (event === "SIGNED_OUT") {
            setSessionRestoreFailed(false);
            ++activation.current;
            activating.current = null;
            setSecurityPrincipal(null);
            setUser(null);
            setRole(null);
            setIsCloudAccount(false);
            setOrganization(EMPTY_ORGANIZATION);
            return;
          }
          if (startupCredentialsReady && session?.user.id && ["SIGNED_IN", "USER_UPDATED", "TOKEN_REFRESHED"].includes(event)) {
            const principal = getSecurityPrincipal();
            if (principal && principal.id !== session.user.id) {
              ++activation.current;
              activating.current = null;
              setSecurityPrincipal(null);
              setUser(null);
              setRole(null);
              setIsCloudAccount(false);
              setOrganization(EMPTY_ORGANIZATION);
            }
            const epoch = activation.current;
            window.setTimeout(() => {
              if (!cancelled && epoch === activation.current && navigator.onLine &&
                  localStorage.getItem("yaqoob_signed_out") !== "true") void activateSession(session.user.id);
            }, 0);
          }
        },
      );
      authSubscription = data.subscription;
    }

    const reconnect = async () => {
      if (!startupCredentialsReady || !isSupabaseReady || localStorage.getItem("yaqoob_demo_mode") === "true") return;
      try {
        const { data, error: sessionError } = await getSupabaseClient().auth.getSession();
        if (cancelled || sessionError) return;
        if (data.session?.user.id && localStorage.getItem("yaqoob_signed_out") !== "true") {
          if (await activateSession(data.session.user.id) === "ready") window.dispatchEvent(new Event("shop-pro:cloud-session-ready"));
        } else {
          setSecurityPrincipal(null);
          setUser(null);
          setRole(null);
          setIsCloudAccount(false);
          setOrganization(EMPTY_ORGANIZATION);
        }
      } catch { /* Transient reconnect must not unmount a verified workspace. */ }
    };
    window.addEventListener("online", reconnect);
    window.addEventListener("shop-pro:authorization-check", reconnect);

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
      authSubscription?.unsubscribe();
      window.removeEventListener("online", reconnect);
      window.removeEventListener("shop-pro:authorization-check", reconnect);
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handleAuthMessage);
      }
    };
  }, [isSupabaseReady]);

  const activate = (profile: UserProfile, org: Organization, cloudAccount = false) => {
    setSessionRestoreFailed(false);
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
    if (activating.current?.id === profileId) return activating.current.result;
    const epoch = ++activation.current;
    const verified = getSecurityPrincipal();
    if (verified && verified.id !== profileId) {
      setSecurityPrincipal(null);
      setUser(null);
      setRole(null);
      setOrganization(EMPTY_ORGANIZATION);
    }
    const current = () => epoch === activation.current && localStorage.getItem("yaqoob_demo_mode") !== "true";
    const clear = () => {
      setSecurityPrincipal(null);
      setUser(null);
      setRole(null);
      setIsCloudAccount(false);
      setIsLocked(true);
      setOrganization(EMPTY_ORGANIZATION);
    };
    const result = (async (): Promise<"ready" | "mfa_required" | "failed"> => {
      const client = getSupabaseClient();
      try {
        const { data: auth, error: userError } = await client.auth.getUser();
        if (userError) throw userError;
        if (auth.user?.id !== profileId) throw new Error("Your cloud session could not be verified.");
        const { data: aal, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError) throw assuranceError;
        if (aal?.currentLevel !== "aal1" && aal?.currentLevel !== "aal2") {
          throw new Error("Shop Pro could not verify your account security.");
        }
        if (!current()) return "failed";
        if (aal.currentLevel === "aal1" && aal.nextLevel === "aal2") {
          clear();
          setPendingMfaProfileId(profileId);
          setMfaChallengeRequired(true);
          return "mfa_required";
        }
        const { data: member, error: membershipError } = await cashbookRpc("cashbook_workspace", undefined, client).maybeSingle();
        if (!current()) return "failed";
        const membership = member as { organization_id?: string; organization_role?: UserProfile["role"] } | null;
        if (membershipError) throw membershipError;
        if (membershipError || !membership?.organization_id || !membership.organization_role ||
            !["OWNER", "MANAGER", "CASHIER"].includes(membership.organization_role)) {
          throw new Error("Shop Pro could not verify an active shop membership.");
        }
        const shopId = membership.organization_id;
        if (verified && (verified.organizationId !== shopId || verified.role !== membership.organization_role)) clear();
        const [profileResult, shopResult] = await Promise.all([
          client.from("profiles").select("id,email,full_name,organization_id,is_active,avatar_url,created_at").eq("id", profileId).eq("organization_id", shopId).maybeSingle(),
          client.from("organizations").select("*").eq("id", shopId).maybeSingle(),
        ]);
        if (profileResult.error || shopResult.error) throw profileResult.error || shopResult.error;
        if (profileResult.data?.is_active !== true ||
            profileResult.data.id !== profileId || profileResult.data.organization_id !== shopId || shopResult.data?.id !== shopId) {
          throw new Error("Shop Pro could not verify your profile and shop.");
        }
        if (!current()) return "failed";
        const profile = await syncVerifiedAuthProfile(client,
          { ...profileResult.data, role: membership.organization_role }, auth.user);
        if (!current()) return "failed";
        const shop = shopResult.data as Organization;
        let localPassword = false;
        try {
          const { cacheVerifiedWorkspace } = await import("../services/verifiedWorkspaceCache");
          await cacheVerifiedWorkspace(shop, profile);
          const account = await sqliteRepository.getLocalAuthAccount(profile.id);
          localPassword = Boolean((await sqliteRepository.getSessionProfile(profile.id))?.password_hash);
          if (!current()) return "failed";
          setLocalAccount(account);
          setHasLocalAccount(Boolean(account));
          setHasPinSetup(Boolean(account?.pin_hash));
          localStorage.setItem(VERIFIED_WORKSPACE, activeIdentity(profile));
        } catch {
          // Verified online access can continue even if the device cache is unavailable.
        }
        if (!current()) return "failed";
        setMfaChallengeRequired(false);
        setPendingMfaProfileId(null);
        setError(null);
        activate(profile, shop, true);
        if (deviceLocked.current) { setSecurityPrincipal(null); setIsLocked(true); }
        setHasPasswordAccount(localPassword || auth.user.identities?.some(identity => identity.provider === "email") === true ||
          auth.user.user_metadata?.password_login_enabled === true);
        return "ready";
      } catch (error) {
        if (current()) {
          if (verified?.id === profileId && getSecurityPrincipal() === verified && isTransientReadError(error)) return "failed";
          clear();
          setMfaChallengeRequired(false);
          setPendingMfaProfileId(null);
          if (navigator.onLine) localStorage.removeItem(VERIFIED_WORKSPACE);
          setError(getErrorMessage(error, "Cloud workspace unavailable."));
        }
        return "failed";
      } finally {
        if (epoch === activation.current) activating.current = null;
      }
    })();
    activating.current = { id: profileId, result };
    return result;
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
    if (isSupabaseReady && (navigator.onLine ? !await hasActiveSupabaseSession(profile.id) : !verifiedOffline(profile))) return false;
    deviceLocked.current = false;
    return activateProfileAfterPinUnlock(profile, org, hasActiveSupabaseSession, activateSupabaseSession, activate);
  };

  const lock = () => {
    deviceLocked.current = true;
    if (!hasPinSetup) return;
    setIsLocked(true);
    setSecurityPrincipal(null);
  };

  const createAccount = async (details: {
    shopName: string;
    ownerName: string;
    email: string;
    pin: string;
    confirmPin: string;
    password?: string;
  }) => {
    const shopName = details.shopName.trim();
    const ownerName = details.ownerName.trim();
    const email = details.email.trim();
    if (!shopName || !ownerName || !details.pin)
      return {
        success: false,
        error: "Shop name, owner name, and PIN are required.",
      };
    if (details.pin.length < MIN_PIN_LENGTH)
      return { success: false, error: "PIN must be at least 4 characters." };
    if (details.pin !== details.confirmPin)
      return { success: false, error: "PIN confirmation does not match." };
    const now = new Date().toISOString();
    const org: Organization = {
      ...EMPTY_ORGANIZATION,
      id: crypto.randomUUID(),
      name: shopName,
      owner_name: ownerName,
      email: email || undefined,
      created_at: now,
      updated_at: now,
    };
    const profile: UserProfile = {
      id: crypto.randomUUID(),
      email,
      full_name: ownerName,
      role: "OWNER",
      organization_id: org.id,
      is_active: true,
      created_at: now,
      ...(details.password ?
        { password_hash: await hashPassword(details.password) }
      : {}),
    };
    const credential = await hashPin(details.pin);
    try {
      await sqliteRepository.createLocalAuthAccount(
        org,
        profile,
        credential.hash,
        credential.salt,
        true,
      );
      (await import("../services/storageEngine")).StorageEngine.createLocalOwnerAccount(org, profile);
      const account = await sqliteRepository.getLocalAuthAccount();
      setLocalAccount(account);
      setHasLocalAccount(true);
      setHasPasswordAccount(Boolean(details.password));
      setOnboardingCompleted(true);
      activate(profile, org);
      return { success: true };
    } catch (creationError) {
      console.error("Local account creation failed:", creationError);
      return {
        success: false,
        error: getErrorMessage(
          creationError,
          "Could not create the local account.",
        ),
      };
    }
  };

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
    const cleanPass = newPassword;
    if (cleanPass.length < 8) {
      return {
        success: false,
        error: "Password must be at least 8 characters.",
      };
    }

    try {
      const target = user;
      const epoch = activation.current;
      if (!target) return { success: false, error: "Sign in to update your password." };
      if (isCloudAccount) {
        await updateCloudPassword(target.id, cleanPass, currentPassword, () => epoch === activation.current);
        setUser(prev => prev?.id === target.id && prev.organization_id === target.organization_id
          ? { ...prev, password_hash: undefined } : prev);
        if (epoch === activation.current) setHasPasswordAccount(true);
        return { success: true };
      }
      if (target) {
        const newHash = await hashPassword(cleanPass);
        if (epoch !== activation.current) throw new Error("Your account changed. Try again.");
        await sqliteRepository.updateProfile({
          id: target.id,
          password_hash: newHash,
        });
        setUser(prev => prev?.id === target.id && prev.organization_id === target.organization_id ? { ...prev, password_hash: newHash } : prev);
        if (epoch === activation.current) setHasPasswordAccount(true);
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
  };
  const saveBusinessProfile = async (fields: BusinessFields) => {
    if (!user || isDemoMode) return { success: false, error: "Sign in to your business account." };
    const result = await saveBusinessFields(user, organization.id, isCloudAccount, fields);
    if (result.success) setOrganization(current => current.id === organization.id ? { ...current, ...result.fields } : current);
    return result;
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
            return {
              error:
                "Your email has not been confirmed yet in Supabase. Please check your inbox for the confirmation email, or ask the admin to turn off 'Confirm email' in Supabase Dashboard (Authentication -> Providers -> Email).",
            };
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
          deviceLocked.current = false;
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

    if (isSupabaseReady && navigator.onLine) return { error: "Cloud sign-in is unavailable. Please retry." };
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
      (isSupabaseReady && !verifiedOffline(profile)) ||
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

  const signUp = async (
    email: string,
    pass: string,
    fullName: string,
    orgName: string,
  ): Promise<{ error?: string; emailConfirmationRequired?: boolean; rateLimitExceeded?: boolean }> => {
    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    const cleanOrg = orgName.trim();

    if (!normalizedEmail || !pass || !cleanName || !cleanOrg)
      return { error: "Please complete all required fields." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return { error: "Please enter a valid email address." };
    }
    if (pass.length < 8)
      return { error: "Password must be at least 8 characters long." };

    if (isSupabaseReady) {
      try {
        const response = await getSupabaseClient().auth.signUp({
          email: normalizedEmail,
          password: pass,
          options: {
            data: {
              full_name: cleanName,
              shop_name: cleanOrg,
              organization_name: cleanOrg,
            },
          },
        });

        if (response.error) {
          const msg = response.error.message.toLowerCase();
          if (msg.includes("already") || msg.includes("exists")) {
            return {
              error: "An account with this email already exists. Please sign in instead.",
            };
          }
          if (
            msg.includes("rate limit") ||
            response.error.status === 429 ||
            (response.error as any).code === "over_email_send_rate_limit"
          ) {
            console.warn(
              "Supabase email confirmation rate limit reached during signUp. Continuing with local account creation...",
            );
            // Fall through to local account creation so the user is never blocked!
          } else {
            return {
              error: response.error.message || "Could not create your account.",
            };
          }
        } else {
          // Supabase returns an empty identities list when email already exists to prevent enumeration
          if (
            response.data.user?.identities &&
            response.data.user.identities.length === 0
          ) {
            return {
              error: "An account with this email already exists. Please sign in instead.",
            };
          }

          if (typeof window !== "undefined") {
            localStorage.removeItem("yaqoob_signed_out");
          }

          // If email confirmation is enabled on the Supabase project
          if (response.data.user && !response.data.session) {
            return {
              emailConfirmationRequired: true,
            };
          }

          // If user is auto-confirmed or session is immediately available
          if (response.data.session && response.data.user) {
            const status = await activateSupabaseSession(response.data.user.id);
            return status === "failed" ? { error: "Shop Pro could not verify the new workspace." } : {};
          }
        }
      } catch (networkErr: any) {
        console.warn("Supabase network error during signUp:", networkErr);
      }
    }

    if (isSupabaseReady) return { error: "Shop signup requires a verified cloud connection." };
    // Offline / Local SQLite account fallback
    const existingSqliteProfile =
      await sqliteRepository.findLocalProfileByEmail(normalizedEmail);
    const existingStorageProfile =
      (await import("../services/storageEngine")).StorageEngine.findLocalProfileByEmail(normalizedEmail);
    if (
      existingSqliteProfile ||
      (existingStorageProfile && existingStorageProfile.id !== "usr-owner-1")
    ) {
      return {
        error: "An account with this email already exists. Please sign in instead.",
      };
    }

    const now = new Date().toISOString();
    const org: Organization = {
      ...EMPTY_ORGANIZATION,
      id: crypto.randomUUID(),
      name: cleanOrg,
      owner_name: cleanName,
      email: normalizedEmail,
      created_at: now,
      updated_at: now,
    };
    const profile: UserProfile = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      full_name: cleanName,
      role: "OWNER",
      organization_id: org.id,
      is_active: true,
      password_hash: await hashPassword(pass),
      created_at: now,
    };

    try {
      await sqliteRepository.createLocalAuthAccount(org, profile, "", "", true);
      (await import("../services/storageEngine")).StorageEngine.createLocalOwnerAccount(org, profile);
      const account = await sqliteRepository.getLocalAuthAccount(profile.id);
      if (typeof window !== "undefined") {
        localStorage.removeItem("yaqoob_signed_out");
      }
      setLocalAccount(account);
      setHasLocalAccount(true);
      setHasPasswordAccount(true);
      setHasPinSetup(false);
      setOnboardingCompleted(true);
      activate(profile, org);
      return {};
    } catch (creationError: any) {
      console.error("Local account creation error:", creationError);
      return {
        error:
          creationError?.message ||
          "Could not create the local account. Please try again.",
      };
    }
  };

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
        localStorage.clear();
        sessionStorage.clear();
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
    const cleanPass = newPassword;
    if (cleanPass.length < 8) {
      return { error: "Password must be at least 8 characters long." };
    }
    try {
      const epoch = activation.current;
      await updateCloudPassword(user?.id, cleanPass, undefined, () => epoch === activation.current);
      if (epoch === activation.current) setIsPasswordRecovery(false);
      try { window.history.replaceState(null, "", window.location.pathname); } catch { /* Auth already acknowledged the change. */ }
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
    setSessionRestoreFailed(false);
    ++activation.current;
    activating.current = null;
    deviceLocked.current = false;
    setSecurityPrincipal(null);
    // Render the signed-out state before any network or browser-storage work.
    setUser(null);
    setRole(null);
    setLocalAccount(null);
    setHasLocalAccount(false);
    setHasPasswordAccount(false);
    setIsCloudAccount(false);
    setHasPinSetup(false);
    setMfaChallengeRequired(false);
    setPendingMfaProfileId(null);
    setOrganization(EMPTY_ORGANIZATION);
    setSecurityPrincipal(null);
    setIsLocked(true);
    try {
      localStorage.setItem("yaqoob_signed_out", "true");
      localStorage.removeItem(ACTIVE_PROFILE_KEY);
      localStorage.removeItem(VERIFIED_WORKSPACE);
    } catch { /* Blocked device storage must not retain the visible workspace. */ }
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
    ++activation.current;
    activating.current = null;
    deviceLocked.current = false;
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
        sessionRestoreFailed,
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
        saveBusinessProfile,
        updateOrganization,
        completeOnboarding,
        isDemoMode,
        enterDemoMode,
        exitDemoMode,
        error,
        clearError: () => setError(null),
      }}
    >
      <BusinessIdentityContext.Provider value={user && organization.id === user.organization_id ? organization : null}>{children}</BusinessIdentityContext.Provider>
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
