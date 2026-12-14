# Shop Pro recovery

Production par kuch restore nahi hua. Neeche ka procedure pehle disposable recovery project par run karo.

## 1. Production backup, migrations se pehle

PostgreSQL 17 tools (`pg_dump`, `pg_restore`, `psql`) ya Docker chahiye. Credentials environment/secret manager se do; command mein paste ya commit mat karo.

```sh
node scripts/database_recovery.mjs backup backups/before-shop-workflows.dump
```

`SHOP_DATABASE_URL` source DB ka private connection string hai. Docker use karna ho to `SHOP_PG_DOCKER=true`. Script consistent PostgreSQL archive, SHA-256 sidecar aur archive-list verification banata hai. Public, private, Auth aur Storage metadata included hain. Storage object bytes is database archive ka hissa nahi; unki separate copy chahiye.

## 2. Disposable target par full rehearsal

Target **alag, empty project** ho. Same applied schema versions banao; [production evidence](production-evidence-2026-12-14.json) authoritative version list hai. Do old unapplied proposals ko implicitly include mat karo. Auth users insert hone par shop provisioning dobara run nahi honi chahiye; native restore trigger suppression use karta hai.

Environment mein target `SHOP_DATABASE_URL`, exact target `RESTORE_CONFIRM_HOST`, aur `RESTORE_EMPTY_PROJECT=CONFIRMED` set karo. Direct project-specific DB host use karo. Same source host blocked hai.

```sh
node scripts/database_recovery.mjs restore backups/before-shop-workflows.dump
```

Checksum mismatch, populated application/Auth target, SQL error ya permission error par restore fail hota hai. `--single-transaction` ki wajah se native restore partial commit nahi karta. Script existing data delete nahi karta; failed target ko inspect karo aur naya disposable target use karo.

Verify:

- Public/private/Auth table counts source snapshot se match.
- Cash/bank balances, stock quantity/value, customer/supplier due, allocations, reversals aur cutover/reactivation state match.
- Owner sign-in, shop isolation, RLS, RPC grants aur next document number sahi hon.
- Recovery target par ek disposable sale/payment/undo test successful ho; source production par nahi.
- Storage objects aur deployment environment separately restore/verify hon.

Is rehearsal ka actual result **not verified** hai. Backup file hona aur backup restore ho sakna alag checks hain.

## 3. Application snapshot recovery SQL

v5 JSON app archive ke liye:

```sh
node --import tsx scripts/restore_database.ts --validate-only backups/shop_pro_backup_DATE.json
node --import tsx scripts/restore_database.ts --recovery-sql backups/shop_pro_backup_DATE.json
```

Generated `.restore.sql` private rakho. Matching empty application schema aur Auth IDs restore hone ke baad `psql` se reviewed SQL chalao. Is path ka engine synthetic PostgreSQL tests mein exercised hai: checksums, empty-target guard, atomic inserts, FK checks, trigger suppression, exact balances aur identity sequence recovery.

JSON archive application tables ka snapshot hai; Auth/private recovery ke liye native archive authoritative hai. REST `--apply` full snapshots ko intentionally accept nahi karta. Existing v2/v3/v4 archives offline validation ke liye supported rehte hain; full recovery ke liye current version use karo.

## 4. Daily backups

Workflow 21:15 UTC / 02:15 Asia/Karachi par runs. It validates JSON and native archives, then uploads only to the configured private backup repository. Secrets ki list implementation report mein hai. Manual workflow ke liye explicit confirmation input bhi retained hai.

First successful real run, scheduled execution, private artifact download aur end-to-end recovery **not verified** hain.
