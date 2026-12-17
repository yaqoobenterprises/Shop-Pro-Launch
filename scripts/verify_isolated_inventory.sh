#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

stack_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/shop-pro-inventory-XXXXXX")
supabase=(./node_modules/.bin/supabase --workdir "$stack_dir")
trap '"${supabase[@]}" stop --no-backup >/dev/null 2>&1 || true; rm -r -- "$stack_dir"' EXIT

mkdir -p "$stack_dir/supabase/migrations"
"${supabase[@]}" init

# Each disposable stack uses its own available host ports. This keeps concurrent
# CI runs isolated without stopping an unrelated local database.
python3 - "$stack_dir/supabase/config.toml" <<'PY'
import pathlib, re, socket, sys
path = pathlib.Path(sys.argv[1])
config = path.read_text()
config, changed = re.subn(
    r'(?m)(^\[auth\.mfa\.totp\]\s*\n)enroll_enabled = false\s*\nverify_enabled = false',
    r'\1enroll_enabled = true\nverify_enabled = true',
    config,
)
if changed != 1:
    raise SystemExit("The isolated Supabase template changed. Review its TOTP configuration.")
ports = set(re.findall(r"(?m)^\s*(?:port|shadow_port|inspector_port|smtp_port|pop3_port)\s*=\s*(\d+)\s*(?:#.*)?$", config))
sockets = []
try:
    mapping = {}
    for port in sorted(ports):
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        sockets.append(sock)
        mapping[port] = str(sock.getsockname()[1])
    config = re.sub(r"(?<!\d)(?:" + "|".join(sorted(ports)) + r")(?!\d)", lambda m: mapping[m.group()], config) if ports else config
    path.write_text(config)
finally:
    for sock in sockets:
        sock.close()
PY
for migration in supabase/migrations/*.sql; do
  case "$(basename "$migration")" in
    # These migrations are absent from the Shop Pro Launch database history.
    20261017062800_*|20261117054753_*) continue ;;
  esac
  cp "$migration" "$stack_dir/supabase/migrations/"
done

# Exercise the candidate through a CLI-generated migration in the disposable stack only.
if [ -f supabase/drafts/supplier-credit.sql ]; then
  "${supabase[@]}" migration new supplier_credit_accounts
  candidate=$(find "$stack_dir/supabase/migrations" -maxdepth 1 -name "*_supplier_credit_accounts.sql" -print)
  test -f "$candidate"
  cp supabase/drafts/supplier-credit.sql "$candidate"
  printf "Isolated supplier migration: %s\n" "$(basename "$candidate")"
fi

"${supabase[@]}" start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
"${supabase[@]}" status -o json | node scripts/verify_isolated_inventory.mjs
"${supabase[@]}" status -o json | SHOP_PRO_ISOLATED_RECOVERY=1 node scripts/recovery/verify-isolated.mjs
