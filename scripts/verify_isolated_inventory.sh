#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

stack_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/shop-pro-inventory-XXXXXX")
supabase=(./node_modules/.bin/supabase --workdir "$stack_dir")
trap '"${supabase[@]}" stop --no-backup >/dev/null 2>&1 || true; rm -r -- "$stack_dir"' EXIT

mkdir -p "$stack_dir/supabase/migrations"
"${supabase[@]}" init
for migration in supabase/migrations/*.sql; do
  case "$(basename "$migration")" in
    # These migrations are absent from the Shop Pro Launch database history.
    20261017062800_*|20261117054753_*) continue ;;
  esac
  cp "$migration" "$stack_dir/supabase/migrations/"
done

"${supabase[@]}" start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
"${supabase[@]}" status -o json | node scripts/verify_isolated_inventory.mjs
