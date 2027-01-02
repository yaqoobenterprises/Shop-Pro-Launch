# Shop Pro recovery and operational checks

This runbook accompanies the zero-budget hardening candidate based on production `48d5c64` (PR #182). Changes are reviewed in draft PR #183. Production accounting classifications, transactions, balances, migrations and the original dirty checkout are preserved.

## What the backup proves

`scripts/recovery/run-local-backup.mjs` opens a TLS certificate/hostname-verified, read-only repeatable-read transaction against the explicitly approved project. It exports a PostgreSQL snapshot shared with native `pg_dump`, fingerprints every archived row, and checks aggregate financial/security invariants. The archive covers `public`, `private`, `auth`, `supabase_migrations` and `storage` tables, schema definitions, functions, triggers, RLS and ACL definitions. Sequence positions are recorded and checked after restore. A default empty `public` schema in the isolated target is retained; only its CREATE SCHEMA archive item is omitted, without a destructive clean/overwrite restore.

Uploaded photos never stop a backup. The Storage catalog (bucket, path, size, owner) is in the archive, and `manifest.json` reports `storage.objects`, `storage.bytes` and `bytesIncluded: false`. Photo bytes are not in this archive: after a restore, people and profiles whose photo is missing show their initials or chosen avatar until the photo is uploaded again. Books, customers, balances and Auth rows are complete. A byte exporter (Supabase Storage S3 credentials as a separate backup secret) is the follow-up if photos must be restored exactly.

The database dump and private manifest are packed and age-encrypted before publication. Only ciphertext/checksum files go to the owner-controlled private recovery repository. Its privacy and initialization are checked before reading source data. The local path then downloads that off-device ciphertext, compares its hash, decrypts it with the independently held identity, restores into a fresh native loopback database and compares every archived table's row count/SHA-256 fingerprint, sequence positions and financial invariants. Authorization catalog checks cover anonymous public definers, client-readable private tables, invoker views and restrictive MFA policies.

The private key is in the owner-selected private Google Drive folder, outside Git and the backup repository. Drive metadata, private permissions and the remote file hash were verified without reading the key into chat. Never share the key folder or put the identity into Actions secrets. Age 1.4 supports the post-quantum hybrid identity used here; an older age binary may not decrypt it. Keep account recovery methods for both Drive and GitHub separately accessible.

## Weekly restore test (v2)

`restore-test.yml` runs `scripts/recovery/weekly-restore.mjs` every Sunday on `main`. It takes a fresh read-only snapshot with the same code as the nightly backup, encrypts it with a key made for that run, decrypts it, restores it into a new loopback database and compares every table, sequence and accounting check. It uploads nothing and does not use the owner's private key, so it does not prove that the owner's key opens a published file.

On a pull request the same test runs on made-up books. There, the files named in `SHOP_PRO_REHEARSE` then run one after the other on the restored copy, and after each every public table must still be the same and the accounting checks must pass. Now these are the undo file and the migration of `20270102090000_fast_books.sql`. The live run never does this.

## Boundaries that remain

- This is a verified **application/Auth database** recovery point, not a complete managed Supabase recovery/cutover. External Auth/provider/SMTP settings, JWT/MFA/Vault encryption roots, platform role passwords/memberships, service configuration and credentials require separately verified private custody. A managed target must prove password/MFA sign-in and shop/role isolation before use. Follow the current [Supabase recovery guidance](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
- Unsynced device-only work is not in a server snapshot. Preserve affected devices and export their existing private recovery bundles. Never clear local queues to resolve uncertainty or invent fresh posting identities for a retry.
- This local schedule needs the Windows user session, laptop, internet and AC power. It cannot run while the laptop is unavailable. A user-private DPAPI-protected local identity allows daily verification while the Drive client is unavailable; the independent Drive key remains essential for recovery on another device. The Actions freshness check detects missed runs.
- GitHub schedules may be delayed, and inactive-repository schedules can be disabled. Native Actions failure notifications require the owner to enable/watch them; receipt has not been independently confirmed. Four checks per day are not continuous uptime monitoring.
- A hosted upload-only workflow never advances the decrypted-restore heartbeat. An encrypted checksum-valid upload is not proof that an owner can recover it.

## Local operation

Use Node 24, native PostgreSQL tools at least as new as the source major version, age 1.4, tar and the existing authenticated `gh` CLI. PostgreSQL/age clients are tools, not production services. Keep private files and temporary restore directories under user-only local permissions.

The local runner reads only these explicitly supplied inputs:

| Input | Purpose |
| --- | --- |
| `BACKUP_ENV_FILE` | Private local file containing `BACKUP_DATABASE_URL` and `BACKUP_DATABASE_PASSWORD`; no arbitrary .env discovery/evaluation. |
| `BACKUP_DATABASE_CA_FILE` | Trusted Supabase CA downloaded through the platform's SSL certificate instructions. TLS verification is never disabled. |
| `BACKUP_REPOSITORY` | Initialized private destination, in owner/repository form. |
| `BACKUP_AGE_IDENTITY` / `BACKUP_AGE_RECIPIENT` | Independently held private identity path and matching public recipient. |

Run `node scripts/recovery/run-local-backup.mjs` from the reviewed checkout. It refuses different projects, transaction poolers, public destinations, overwritten recovery directories and mismatched identities. Process arguments/logs do not contain passwords. Failed snapshots/drills do not advance freshness. Private diagnostic files may remain after a failed drill; inspect locally, then remove only generated, stopped test directories after resolving the failure. Successful plaintext snapshot/restore directories are removed; ciphertext recovery points are preserved. The older DPAPI snapshot is also preserved.

`install-local-task.ps1 -ConfigurationPath <private-file>` registers only the new `ShopPro-Verified-Encrypted-Backup` task, daily at 03:00 local time, with catch-up/retries, a 30-minute deadline, the stable system PowerShell host, an interactive limited principal and no stored Windows password. It refuses to overwrite an existing task/launcher. The private configuration references paths, the private repository and an exact tested checkout commit; it does not duplicate the database password or plaintext key contents. The copied launcher rejects changed commits or dirty tracked code. Update its recorded commit only after reviewing/testing a new candidate.

Private configuration fields are `CheckoutPath`, `ReviewedCommit`, `NodeDirectory`, `PgDirectory`, `AgeDirectory`, `EnvironmentFile`, `DatabaseCaFile`, `IdentityFile`, `RecipientFile`, `Repository` and `LogFile`; optional `ProtectedIdentityFile` references the DPAPI CurrentUser encrypted local identity. Decryption creates only a temporary identity in the user's private LocalAppData directory, clears its byte buffer and removes the file in `finally`. That local cache cannot replace the independent Drive key. Configuration/launcher/logs stay outside Git. Inspect `Get-ScheduledTaskInfo -TaskName ShopPro-Verified-Encrypted-Backup` for the last result; a scheduled next run does not prove a successful run.

## Hosted checks and activation

`operations-health.yml` is main-only, in the protected `production-backups` environment. That environment now admits **only main**; the obsolete activation-branch exception was removed. Current owner-authorized environment values are configured, without printing their contents. The monitor uses a privileged backup connection inside read-only sessions; database-enforced least-privilege monitoring would require a separately reviewed production role/grant change. Do not expose this credential to branch/PR jobs.

The monitor checks `/`, `/reports`, the versioned/non-stale worker, unauthenticated AI rejection, a 36-hour verified-backup heartbeat and 14 aggregate security/accounting invariants. The added transfer check requires exactly one negative source leg and one equal positive destination leg, correct shop/accounts and zero net amount. Payment/document overallocations are detected without modifying FIFO or cancellation rules. No customer values, query payloads, counts, hashes or credentials are public logs/artifacts. The monitor cannot centrally observe an offline device queue or certify a provider that was not called.

`SHOP_PRO_HEALTH_ENABLED=true` is configured; scheduling begins only after the new workflow is merged to main. Enable Actions failure notifications in the owner account and verify actual receipt with a separate, non-production failing fixture. Unit tests already exercise stale/missing/future heartbeats, unavailable/oversized/malformed public responses, an unprotected API and nonzero financial invariants. Production failures were not manufactured.

The replacement `daily-backup.yml` uploads encrypted native snapshots; the former plaintext public-table JSON upload path is removed. `SHOP_PRO_BACKUPS_ENABLED` remains **false**. Independent hosted uploads require an owner-created narrowly scoped token for the private destination, stored as `BACKUP_REPO_TOKEN` in the main-only environment. Never copy the broad local GitHub CLI token into Actions. The public recipient and private repository name are configured; the private identity is never sent to a runner. No destination token was created or paid service activated. Native local verified backups work using the existing local CLI identity.

The workflows use standard Linux runners in this public application repository, not private-repository Actions minutes or paid runners. No Actions artifact uploads or new paid drains/resources/plans are used. See [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Retention deletion is deliberately absent: never delete the only verified recovery point. Review private ciphertext size/retention periodically and keep multiple verified points before any owner-approved cleanup.

## Recovery sequence and rollback

1. Preserve current records and affected offline devices. Stop a suspected faulty posting path through the existing incident process; do not clear history or apply old migrations.
2. Obtain the selected private ciphertext/checksum and independent Drive identity from their owner-controlled accounts. Check source provenance and hash, then use `decryptSnapshot` to unpack only the two regular expected files. A wrong key, modified ciphertext, unknown member or unsafe path must fail.
3. Use `rehearseLocalRestore`/`verifyRestore` against a new disposable loopback database named `shop_pro_restore_<random hex>`. Never pass a hosted connection, existing business database or a clean/drop option. Verify all fingerprints, sequence positions, current invariants and authorization catalogs. Preserve private failure evidence without publishing it.
4. Prepare managed platform settings/roles/services/secrets in an isolated recovery environment. Prove real Auth/MFA, owner/manager/cashier permissions, shop separation and transaction/report/export behavior. Reconcile all entries after the snapshot, including unacknowledged/queued work, before proposing a cutover. Never replay historical proposals `20261017062800` or `20261117054753` simply because they are checked in.
5. Obtain owner approval for a concrete cutover. This candidate does not implement a production restore, migration, merge or deployment.

To roll back this hardening, disable the two enabling variables and only the newly named local task, keep all recovery points/identities, and revert the application/CI changes through a reviewed PR. Leave main's required CI/admin/approval protections intact. The retained pre-#182 frontend rollback remains available; a frontend rollback never reverses transactions or database migrations.
