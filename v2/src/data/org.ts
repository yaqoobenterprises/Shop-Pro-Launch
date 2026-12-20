import type { SupabaseClient } from "@supabase/supabase-js";
import type { Organization } from "../engine/types";
import { Atom } from "./observable";
import { appError, AppError } from "./supabase";
export class Organizations {
  readonly selected$ = new Atom<string | null>(null);
  readonly businesses$ = new Atom<Organization[]>([]);
  constructor(
    private client: SupabaseClient,
    readonly userId: string,
    private storage?: Pick<Storage, "getItem" | "setItem">,
  ) {
    this.selected$.set(storage?.getItem(`v2-business:${userId}`) || null);
  }
  async list() {
    const r = await this.client
      .from("members")
      .select("org_id,organizations(*)")
      .eq("user_id", this.userId)
      .eq("active", true);
    if (r.error) throw appError(r.error, r.status);
    const rows = (r.data ?? []).flatMap((row) =>
      row.organizations ? [row.organizations as unknown as Organization] : [],
    );
    this.businesses$.set(rows);
    const chosen = this.selected$.getSnapshot();
    if (chosen && !rows.some((r) => r.id === chosen)) this.select(null);
    if (!this.selected$.getSnapshot() && rows[0]) this.select(rows[0].id);
    return rows;
  }
  select(id: string | null) {
    if (id && !this.businesses$.getSnapshot().some((r) => r.id === id))
      throw new AppError("business", "Choose one of your businesses");
    this.selected$.set(id);
    this.storage?.setItem(`v2-business:${this.userId}`, id ?? "");
  }
  async createOrganization(name: string, ownerName: string) {
    const r = await this.client.rpc("create_organization", {
      p_name: name,
      p_owner_name: ownerName,
    });
    if (r.error) throw appError(r.error, r.status);
    await this.list();
    this.select(r.data as string);
    return r.data as string;
  }
}
