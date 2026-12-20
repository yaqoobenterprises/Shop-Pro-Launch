import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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
  if (e.code === "P0001")
    return new AppError(e.hint ?? "invalid", e.message ?? "Check the details");
  const retryable =
    error instanceof TypeError ||
    http === 0 ||
    (http !== undefined && (http >= 500 || http === 429)) ||
    /fetch|network|connection/i.test(e.message ?? "");
  if (e.name === "AbortError")
    return new AppError("cancelled", "Sync was stopped", true);
  return new AppError(
    retryable ? "network" : (e.code ?? (http === 401 ? "auth" : "request")),
    retryable
      ? "Could not connect. Try again"
      : (e.message ?? "Could not save. Try again"),
    retryable,
  );
}
let singleton: SupabaseClient | undefined;
export function getSupabase(): SupabaseClient {
  if (singleton) return singleton;
  const env =
    (import.meta as ImportMeta & { env?: Record<string, string> }).env ?? {};
  const url = env.VITE_SUPABASE_URL,
    key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new AppError(
      "configuration",
      "Set the public Supabase connection settings",
    );
  let role: string | undefined;
  try {
    role = JSON.parse(
      atob(key.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/")),
    ).role;
  } catch {
    /* Publishable keys need no JWT decoding. */
  }
  if (key.startsWith("sb_secret_") || role === "service_role")
    throw new AppError("configuration", "Use a public Supabase key");
  singleton = createClient(url, key);
  return singleton;
}
export class SupabaseTransport implements Transport {
  constructor(private client: SupabaseClient) {}
  async rpc<T>(
    fn: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    try {
      let query = this.client.rpc(fn, args);
      if (signal) query = query.abortSignal(signal);
      const result = await query;
      if (result.error) throw appError(result.error, result.status);
      return result.data as T;
    } catch (e) {
      throw appError(e);
    }
  }
  async entry(
    orgId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<ServerEntry | null> {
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
