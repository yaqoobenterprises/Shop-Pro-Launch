import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHmac, randomUUID } from "node:crypto";

export interface LocalSettings {
  url: string;
  anon: string;
  service: string;
}
export function localSettings(): LocalSettings {
  const require = createRequire(import.meta.url),
    pkg = require("supabase/package.json"),
    cli = resolve(
      require.resolve("supabase/package.json"),
      "..",
      pkg.bin.supabase,
    );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("SUPABASE_")),
  );
  let output: string;
  try {
    output = execFileSync(
      process.execPath,
      [cli, "status", "-o", "env", "--workdir", process.cwd()],
      { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch {
    throw new Error(
      "Start the isolated local Docker stack with npm run db:start",
    );
  }
  const values = Object.fromEntries(
    output.split(/\r?\n/).flatMap((line) => {
      const m = /^([A-Z_]+)="?(.*?)"?$/.exec(line);
      return m ? [[m[1]!, m[2]!]] : [];
    }),
  );
  const url = values.API_URL,
    anon = values.ANON_KEY,
    service = values.SERVICE_ROLE_KEY;
  if (!url || !anon || !service)
    throw new Error("Local CLI status did not return the test credentials");
  const parsed = new URL(url);
  if (
    !["localhost", "127.0.0.1"].includes(parsed.hostname) ||
    parsed.port !== "55321"
  )
    throw new Error("Live tests only run against the isolated local project");
  return { url, anon, service };
}
export function client(settings: LocalSettings, key = settings.anon) {
  return createClient(settings.url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `live-${randomUUID()}`,
    },
  });
}
export async function call<T>(
  actor: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  const r = await actor.rpc(fn, args);
  if (r.error)
    throw new Error(`${fn} failed: ${r.error.code} ${r.error.hint ?? ""}`);
  return r.data as T;
}
export async function actor(settings: LocalSettings, admin: SupabaseClient) {
  const email = `v2-${randomUUID()}@example.test`,
    password = `Local-${randomUUID()}-A1!`;
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error)
    throw new Error(`Local user creation failed: ${created.error.code}`);
  const login = async () => {
    const c = client(settings),
      r = await c.auth.signInWithPassword({ email, password });
    if (r.error) throw new Error(`Local sign-in failed: ${r.error.code}`);
    return c;
  };
  const c = await login();
  return { client: c, userId: created.data.user.id, login };
}
export const id = () => randomUUID();
export function totp(secret: string) {
  // RFC 6238 interoperability for the test's own GoTrue enrollment secret.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.toUpperCase().replace(/=+$/, "")]
    .map((c) => {
      const n = alphabet.indexOf(c);
      if (n < 0) throw new Error("Invalid local enrollment secret");
      return n.toString(2).padStart(5, "0");
    })
    .join("");
  const bytes = Buffer.from(
      (bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)),
    ),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac("sha1", bytes).update(counter).digest(),
    offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
export const container = "supabase_db_shop-pro-v2";
export function docker(args: string[], input?: string) {
  try {
    return execFileSync(
      "docker",
      ["exec", ...(input ? ["-i"] : []), container, ...args],
      {
        encoding: "utf8",
        input,
        stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
        maxBuffer: 32 * 1024 * 1024,
      },
    );
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "");
    const category =
      /permission denied|already exists|does not exist|connection refused|must be owner/i.exec(
        stderr,
      )?.[0] ?? "database command error";
    // Do not print SQL/COPY context: a complete auth dump contains private data.
    throw new Error(`Local ${args[0]} failed (${category})`);
  }
}
