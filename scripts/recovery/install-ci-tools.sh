#!/usr/bin/env bash
set -euo pipefail
# Standard public-repository Linux runners only; no paid action or artifact store.
tool_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/shop-pro-recovery-tools-XXXXXX")
curl --fail --silent --show-error --location 'https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz' -o "$tool_dir/age.tar.gz"
echo "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd  $tool_dir/age.tar.gz" | sha256sum -c -
tar -xf "$tool_dir/age.tar.gz" -C "$tool_dir"
echo "$tool_dir/age" >> "$GITHUB_PATH"
if [ "${SHOP_PRO_SKIP_NATIVE_PG:-0}" = 1 ]; then exit 0; fi
pg_bin=$(find /usr/lib/postgresql -maxdepth 3 -name initdb -type f | sort -V | tail -n 1 | xargs dirname)
test -n "$pg_bin" && test -x "$pg_bin/pg_dump" && test -x "$pg_bin/pg_restore"
pg_major=$("$pg_bin/pg_dump" --version | sed -E 's/.* ([0-9]+)\..*/\1/')
test "$pg_major" -ge 17
echo "$pg_bin" >> "$GITHUB_PATH"
