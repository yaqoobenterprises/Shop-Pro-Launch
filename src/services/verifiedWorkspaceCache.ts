import type { LocalAuthAccount, Organization, UserProfile } from "../types";
import { getSqliteDatabase } from "./sqliteEngine";

export async function cacheVerifiedWorkspace(shop: Organization, profile: UserProfile) {
  const db = await getSqliteDatabase();
  const now = new Date().toISOString();
  const { id, name, owner_name, currency, currency_symbol, country, timezone, business_category,
    tax_rate, tax_enabled, invoice_prefix, next_invoice_number, created_at, region_configured } = shop;
  const member = { email: profile.email, full_name: profile.full_name, role: profile.role,
    organization_id: id, is_active: 1, avatar_url: profile.avatar_url ?? null };
  const organization = { name, owner_name, currency, currency_symbol, country, timezone, business_category,
    tax_rate, tax_enabled: Number(tax_enabled), invoice_prefix, next_invoice_number, region_configured: Number(region_configured ?? true),
    ...(profile.role === "OWNER" ? { email: shop.email, phone: shop.phone, address: shop.address } : {}) };
  await db.execute("BEGIN;");
  try {
    for (const [table, key, created, fields] of [
      ["organizations", id, created_at, organization], ["profiles", profile.id, profile.created_at, member],
    ] as const) {
      const [existing] = await db.select("SELECT id FROM " + table + " WHERE id = ?", [key]);
      const keys = Object.keys(fields);
      const values = Object.values(fields).map(value => value ?? null);
      if (existing) {
        await db.execute("UPDATE " + table + " SET " + keys.map(field => field + " = ?").join(", ") + ", updated_at = ? WHERE id = ?",
          [...values, now, key]);
      } else {
        await db.execute("INSERT INTO " + table + " (id, created_at, updated_at, " + keys.join(", ") + ") VALUES (" +
          Array.from({ length: keys.length + 3 }, () => "?").join(", ") + ")", [key, created, now, ...values]);
      }
    }
    const [auth] = await db.select<LocalAuthAccount>("SELECT * FROM local_auth_accounts WHERE profile_id = ?", [profile.id]);
    if (auth && auth.organization_id !== id) {
      await db.execute("UPDATE local_auth_accounts SET organization_id = ?, updated_at = ? WHERE id = ?", [id, now, auth.id]);
    } else if (!auth) {
      await db.execute("INSERT INTO local_auth_accounts (id, organization_id, profile_id, pin_hash, pin_salt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [crypto.randomUUID(), id, profile.id, "", "", now, now]);
    }
    await db.execute("COMMIT;");
  } catch (error) {
    await db.execute("ROLLBACK;");
    throw error;
  }
}
