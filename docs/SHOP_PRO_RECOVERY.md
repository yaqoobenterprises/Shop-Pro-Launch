# Yaqoob Enterprises recovery runbook

## Current cashbook and Inventory rehearsal — 6 December 2026

The current application has no expanded finance engine. Recovery verification now reconciles original cashbook accounts and transfer nets, standard Inventory quantities and every movement's running balance. The restore test uses the actual current Auth/MFA, account reads, Inventory RPC and server-authorized cashbook AI snapshot; references to removed finance reports have been replaced. Zero-stock items with no movement history are valid. Drift or damaged historical balances fail verification.

CI rehearses the complete encrypted database/Storage archive into a separate database and separate same-version Auth/PostgREST/Storage services. It validates all table counts, decrypted archive and file hashes, the restored user's password/MFA, account balances, stock quantities, the exact test receipt and direct-table denial. Only a synthetic summary is uploaded; plaintext backups, test credentials and decryption identities stay inside the disposable runner.

Current-code recovery compatibility passed on commit `34796094abad467108d4ea23effbbea2f1637486`: the complete synthetic rehearsal took 8 seconds in [isolated CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47671723247). A production-derived snapshot and independently retained recovery key still need verification. The private destination `yaqoobenterprises/Shop-Pro-Backups` has now been created and its privacy verified; no business data or credentials were published. Backup credentials remain to be entered privately. The D:/Google Drive copy is not an offline copy.

Status: implemented and synthetically rehearsed; production activation remains gated. On 6 December 2026 the owner resumed the private custody/credential setup and confirmed availability. Preserve the existing identities; do not claim custody/recovery is verified until the retained copy is tested. Read [progress](SHOP_PRO_PROGRESS.md) and the [approved plan](SHOP_PRO_PLAN.md).

## What has been demonstrated

The isolated Supabase job on `98ff279` encrypted a consistent PostgreSQL/Storage archive, decrypted it with a separately held test identity, restored a separate database and started separate Auth, PostgREST and Storage services. All table counts, journal/stock/account checks, stored-file hashes, password/MFA sign-in, authorized reports and base-table ACLs passed. The small synthetic rehearsal took **5 seconds**. [Evidence](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47519929086).

This is not a measured production RTO. Before release, rehearse a production-derived backup in an isolated target and record the actual duration, data point and owner acceptance. Target RPO is at most 24 hours; target RTO is at most 4 hours.

## Backup and custody

- `snapshot_database.mjs` uses one exported repeatable-read snapshot for the custom PostgreSQL dump, table counts, financial checks and Storage metadata. It downloads files and rejects a changed Storage inventory instead of claiming a complete snapshot.
- Hosted connections require TLS certificate validation and a direct or session-pooler connection. Transaction pooling on port 6543 is rejected. Supply the project's public CA certificate if system trust does not verify its certificate.
- The complete archive is encrypted with `age` before private publication. Only the public encryption recipient belongs in GitHub. Keep the private identity in the owner's independently secured custody, with a tested second copy. The decryption identity is never a workflow secret.
- Archive provenance is signed by the public application repository's GitHub Actions identity. Verify the expected repository, workflow, source ref and reviewed commit before decrypting. Ciphertext checksums alone do not prove who created an archive.
- Scheduled snapshots run at 06:15 and 18:15 Asia/Karachi, retain 90 days and have a separate three-hour age monitor. Workflow failure notifications and the age monitor must be enabled and demonstrated before claiming the RPO target.
- The old public-table JSON archive is supplementary. It is no longer uploaded automatically as a production backup.

## Activation prerequisites

Review the concrete configuration before enabling production reads. Do not put credentials in chat or Git. On 5 December 2026, this user-owned repository had no repository secrets, variables or environments; the expected `production-backups` environment is not configured yet. The table specifies required destinations, not already-existing credentials. Hosted configuration evidence is in [the configuration review](SHOP_PRO_HOSTED_CONFIGURATION.md).

| Setting | Destination | Purpose |
| --- | --- | --- |
| `SUPABASE_DB_URL` | GitHub secret | Direct/session connection for `xarbzazjzcaezcpstiga`; no transaction pooler. |
| `SUPABASE_DB_CA_CERT` | GitHub secret/config | Public CA PEM if required for strict verification. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | GitHub secrets | Verify/download Storage; never browser variables. |
| `BACKUP_REPO_NAME`, `BACKUP_REPO_TOKEN` | GitHub secrets | Restricted private destination. Its privacy is checked before export and again before upload. |
| `BACKUP_AGE_RECIPIENT` | GitHub variable | Public `age` or dedicated SSH Ed25519 encryption recipient. |
| `BACKUP_RECOVERY_CONFIG_JSON` | GitHub secret | Reviewed recovery configuration and references to separately held secrets. Must contain `reviewed: true`. |
| `SHOP_PRO_BACKUPS_ENABLED` | GitHub variable | Enable schedules only after the first verified backup and owner custody confirmation. |

The configuration manifest must record database/extension versions, deployed application commit, migration state, Auth provider/redirect/password/MFA settings, SMTP setup, Storage settings, DNS/domain settings, Vercel configuration and the location of required secrets. Start from [the unapproved template](recovery-config.example.json), resolve every pending entry and review the actual values before setting `reviewed: true`. The snapshot refuses an incomplete versioned manifest. Do not pretend API keys or provider settings are contained in a database dump. A new hosted project may need new JWT/API keys, session invalidation and MFA re-enrollment; verify this with the actual target before release.

`scripts/create_backup_identity.ps1` prepares a dedicated SSH Ed25519 identity outside the repository and restricts its Windows ACL. Agree custody first. Never overwrite an existing identity or expose its contents in tool output. Test that the owner's retained copy decrypts an archive before enabling schedules.

For the existing Windows version-2 identity, `scripts/verify_backup_custody.ps1 -AgePath <official-age.exe>` opens an interactive, user-controlled check. It can test the existing encrypted copy or create a separate copy without overwriting either original. Only the user enters the phrase. Decrypted key material is restricted to a temporary private folder, checked against the original and used to decrypt a public-recipient challenge, then removed. The safe custody report distinguishes this local check, owner attestations about independent retention, and the still-required production archive restore. An internal D: directory is not independent storage.

An initial manual backup may run from the exact reviewed `codex/cashbook-backup-activation` commit before merge: `confirm_live_backup=true` and `approved_commit` must match that run's head SHA. The `production-backups` environment restricts secrets to that branch and `main`; the age monitor uses the same environment. Schedules remain disabled until the first backup and retained-key restore are verified. This avoids merging application changes just to establish the required pre-migration backup. A reviewed configuration and owner custody/credential inputs are still required.

## Restore procedure

1. Record the incident, stop conflicting financial writes, preserve device drafts and choose the last verified snapshot. Identify an isolated recovery target; never point an untested restore at production or the unrelated existing Supabase project.
2. Download the encrypted archive, checksum and provenance bundle from the configured private repository. Verify the provenance with `gh attestation verify`, the application repository, `.github/workflows/daily-backup.yml`, the expected source ref and the reviewed source digest. For offline verification use the retained signed bundle and trusted roots; do not skip provenance checking.
3. Decrypt on the isolated trusted machine using the owner's independent identity. Keep plaintext dumps, Auth records and configuration private. Validate archive member paths before extraction, then compare `database.dump` and all file hashes with the manifest.
4. Use a compatible PostgreSQL/Supabase stack with the recorded roles and extension/service versions. The custom archive preserves managed schema/owner information. The rehearsal restores an **empty isolated database**. A new managed Supabase project already has protected schemas: follow Supabase's supported restore procedure and resolve owner/version compatibility in isolation. Do not blindly restore the full custom dump over a running managed project.
5. Restore files into the target Storage backend and confirm every hash. Metadata alone is not file content. Restore/reconfigure Auth, SMTP, provider/redirect settings, MFA/JWT handling, domain configuration and deployment secrets from the reviewed manifest and separate custody.
6. Compare every table count, cashbook account movements, transfer nets, standard Inventory quantities and historical running balances. Sign in to the restored system, complete MFA, test authorization/tenant isolation, retrieve a file and reproduce a representative receipt/report. Never use another staff member's credentials to do this.
7. Record elapsed time, actual snapshot time, any data gap and unresolved issues. Reconcile retained offline drafts and manual incident records individually; never replay them blindly. Obtain owner acceptance before the final target/domain switch. Keep the original system and old books intact until that acceptance.

Official references: [Supabase restore coverage and compatibility](https://supabase.com/docs/guides/self-hosting/restore-from-platform), [GitHub attestation verification](https://cli.github.com/manual/gh_attestation_verify), [age](https://age-encryption.org/).
