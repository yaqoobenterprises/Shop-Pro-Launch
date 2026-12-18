# Security

A passing automated suite or empty advisor result is not a full security certification. Check current GitHub alerts, Supabase advisors, deployed permissions, and application tests before a security-sensitive release.

## Report a vulnerability

Use **Report a vulnerability** in GitHub Security when available, or contact the repository owner privately. Include the affected feature, version or commit, and potential impact. Use synthetic data in supporting evidence. Keep credentials and real shop data private.

## Credentials

`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are public browser configuration. The legacy `VITE_SUPABASE_ANON_KEY` remains a compatibility alias. Never put a database password, Supabase secret/service-role key, backup token, or Groq key in a `VITE_` variable or browser bundle.

Vite rejects recognizable Supabase server keys in browser configuration. Server credentials still require least privilege, private storage, and rotation if exposed. `.env` and `.env.*` are ignored; `.env.example` contains configuration names/placeholders. Do not print secret values in logs or diagnostics. Removing a committed secret does not revoke it.

Tests disable environment-file loading and use reserved `.invalid` Supabase configuration. They must not inherit a developer's live project.

## Verified data boundary

On 2 December 2026, read-only production inspection found RLS enabled on all 28 public application tables and invoker rights on all three reporting views. The five 28 November rollout migrations are recorded remotely. The current database security advisor no longer reports the older callable-definer warnings.

Leaked-password protection remains disabled. Check plan support and [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) before changing this setting.

## Open security work

- Use active organization membership as the single role authority across policies, provisioning, and UI identity. Preserve revocation and demotion through subsequent sign-in/provisioning.
- Fail closed when authoritative cloud profile, membership, or organization cannot be verified. Do not synthesize an OWNER workspace from missing query results.
- Cover sign-out, in-flight activation, multiple tabs, token refresh, offline return, and MFA with provider-level integration tests.
- Require active shop/MFA authorization and bounded per-user usage at the AI endpoint. Browser-supplied financial context is not independently verified by the server.
- Maintain the required GitHub checks and rehearse encrypted database recovery before release.

## Changes and recovery

Review exact policy/schema SQL, compare live migration history, and test role/tenant/MFA cases on an isolated project before production application. Confirm a current recoverable backup and a release rollback procedure. Do not apply archived migrations or use `db push` to bypass history drift.

The backup workflow is on demand. Its private-repository check and archive checksum do not prove consistent snapshot recovery; full recovery remains a release blocker. Device pending-work recovery and cloud database recovery have different scopes.
