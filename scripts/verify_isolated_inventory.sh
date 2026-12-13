#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

stack_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/shop-pro-inventory-XXXXXX")
supabase=(./node_modules/.bin/supabase --workdir "$stack_dir")
trap '"${supabase[@]}" stop --no-backup >/dev/null 2>&1 || true; rm -r -- "$stack_dir"' EXIT

mkdir -p "$stack_dir/supabase/migrations"
"${supabase[@]}" init
# Deferred-trigger role behavior differs in PostgreSQL18; verify the deployed17 contract.
node --input-type=module - "$stack_dir/supabase/config.toml" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
const path = process.argv[2];
const config = readFileSync(path, 'utf8');
const majorVersion = /^[ \t]*major_version[ \t]*=[ \t]*\d+[ \t]*$/m;
assert.match(config, majorVersion, 'The isolated database version must be explicit');
writeFileSync(path, config.replace(majorVersion, 'major_version = 17'));
NODE
for migration in supabase/migrations/*.sql; do
  case "$(basename "$migration")" in
    # These migrations are absent from the Shop Pro Launch database history.
    20261017062800_*|20261117054753_*) continue ;;
    # Node applies legacy extensions after preservation checks, then all five independent book migrations.
    *_party_credit_books.sql|*_party_credit_workflows.sql|*_account_codes.sql|*_accounting_*.sql) continue ;;
  esac
  cp "$migration" "$stack_dir/supabase/migrations/"
done

"${supabase[@]}" start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
"${supabase[@]}" status -o json | SHOP_PRO_ISOLATED_DB_DIR="$stack_dir" node scripts/verify_isolated_inventory.mjs
