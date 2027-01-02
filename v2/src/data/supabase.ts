import { createClient, type SupabaseClient, type Session } from "@supabase/supabase-js";
import type { Failure, ServerEntry, Transport } from "./types";
export class AppError extends Error implements Failure {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "AppError";
  }
}
/** A code from PostgreSQL itself: the request reached the database and the database answered. */
const sqlState = /^(?=.*\d)[0-9A-Z]{5}$/;
/** The database is away for everybody: starting, stopping, full, read-only or out of connections. */
const away = /^(08...|57P..|53100|53300|25006|PGRST00\d)$/;
/** Someone else was in the way for a moment: a serialization failure, a deadlock or a lock timeout. */
const inTheWay = /^(40...|55P03)$/;
/** Three kinds of failure can be tried again. "network": no answer, a gateway or the whole server is away. "busy":
 *  another save was in the way. "server": the server itself could not finish this one request, for example in time. */
export function appError(error: unknown, status?: number): AppError {
  if (error instanceof AppError) return error;
  const e = (error && typeof error === "object" ? error : {}) as {
    code?: string;
    hint?: string;
    message?: string;
    status?: number;
    name?: string;
  };
  const http = status ?? e.status;
  if (e.code === "P0001") return new AppError(e.hint ?? "invalid", e.message ?? "Check the details");
  if (e.name === "AbortError") return new AppError("cancelled", "Sync was stopped", true);
  const code = e.code ?? "",
    answered = sqlState.test(code) && !away.test(code);
  if (inTheWay.test(code)) return new AppError("busy", "The books are busy. Try again", true);
  if (code === "57014") return new AppError("server", "The server took too long. Try again", true);
  if (http !== undefined && http >= 500 && (answered || /^PGRST(?!00)/.test(code)))
    return new AppError("server", "The server could not finish this. Try again", true);
  const retryable =
    !answered &&
    (error instanceof TypeError ||
      away.test(code) ||
      http === 0 ||
      (http !== undefined && (http >= 500 || [408, 425, 429].includes(http))) ||
      // Success, but not from our server: a sign-in page of the Wi-Fi, or an answer cut off on the way.
      (!code && http !== undefined && http >= 200 && http < 300) ||
      /fetch|network|connection/i.test(e.message ?? ""));
  return new AppError(
    retryable ? "network" : (e.code ?? (http === 401 ? "auth" : "request")),
    retryable ? "Could not connect. Try again" : (e.message ?? "Could not save. Try again"),
    retryable,
  );
}
let singleton: SupabaseClient | undefined;
export function getSupabase(config?: { url: string; key: string }): SupabaseClient {
  if (singleton) return singleton;
  const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env ?? {};
  const url = config?.url ?? env.VITE_SUPABASE_URL,
    key = config?.key ?? env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new AppError("configuration", "Set the public Supabase connection settings");
  let role: string | undefined;
  try {
    role = JSON.parse(atob(key.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))).role;
  } catch {
    /* Publishable keys need no JWT decoding. */
  }
  if (key.startsWith("sb_secret_") || role === "service_role")
    throw new AppError("configuration", "Use a public Supabase key");
  // Supabase's own constructor subscribes to Auth (and can refresh an expired
  // token). Keep the SDK itself lazy so opening remembered IndexedDB books
  // performs no network request before their first paint.
  let client: SupabaseClient | undefined;
  singleton = new Proxy({} as SupabaseClient, {
    get(_target, property) {
      client ??= createClient(url, key, { auth: { autoRefreshToken: false } });
      const value = Reflect.get(client, property, client);
      return typeof value === "function" ? value.bind(client) : value;
    },
  });
  return singleton;
}
export class SupabaseTransport implements Transport {
  constructor(private client: SupabaseClient) {}
  async rpc<T>(fn: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    try {
      let query = this.client.rpc(fn, args);
      if (signal) query = query.abortSignal(signal);
      const result = await query;
      if (result.error) throw appError(result.error, result.status);
      // Every function we call answers with its row. An empty answer came from something on the way.
      if (result.data === null || result.data === undefined)
        throw new AppError("network", "Could not connect. Try again", true);
      return result.data as T;
    } catch (e) {
      throw appError(e);
    }
  }
  async entry(orgId: string, id: string, signal?: AbortSignal): Promise<ServerEntry | null> {
    try {
      let query = this.client
        .from("entries")
        .select("*,lines:entry_lines(*)")
        .eq("org_id", orgId)
        .eq("id", id);
      if (signal) query = query.abortSignal(signal);
      const result = await query.maybeSingle();
      if (result.error) throw appError(result.error, result.status);
      return result.data as ServerEntry | null;
    } catch (e) {
      throw appError(e);
    }
  }
}

/** Cached identity is for device data only; PostgreSQL still authorizes every RPC. */
export function readStoredSession(storage?: Pick<Storage, "getItem">, storageKey?: string): Session | null {
  try {
    storage ??= localStorage;
    const url = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_SUPABASE_URL;
    storageKey ??= url ? `sb-${new URL(url).hostname.split(".")[0]}-auth-token` : "";
    const row = JSON.parse(storage.getItem(storageKey) ?? "null") as Session | null;
    return row?.user?.id && row.access_token && row.refresh_token && typeof row.expires_at === "number"
      ? row
      : null;
  } catch {
    return null;
  }
}
