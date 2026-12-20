import { spawn, execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
const action = process.argv[2];
const commands = {
  start: [
    "start",
    "--exclude",
    "edge-runtime,imgproxy,postgres-meta,supavisor,studio,storage-api,realtime,logflare,vector,mailpit",
  ],
  reset: ["db", "reset", "--yes"],
  stop: ["stop"],
};
if (!(action in commands)) throw new Error("Choose start, reset or stop");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("SUPABASE_")),
);
// npm's CLI package layout is resolved through its declared bin, across platforms.
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const pkg = require("supabase/package.json");
const cli = resolve(
  require.resolve("supabase/package.json"),
  "..",
  typeof pkg.bin === "string" ? pkg.bin : pkg.bin.supabase,
);
const child = spawn(
  process.execPath,
  [cli, ...commands[action], "--workdir", process.cwd()],
  { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let errors = "";
mkdirSync(".artifacts", { recursive: true });
const redact = (text) =>
  text.replace(
    /eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_(?:secret|publishable)_[\w-]+/g,
    "[redacted]",
  );
child.stdout.on("data", () => {});
child.stderr.on("data", (data) => {
  errors = (errors + data).slice(-16000);
  writeFileSync(`.artifacts/db-${action}.log`, redact(errors));
});
child.on("error", () => {
  console.error("Could not start the local Supabase CLI");
  process.exitCode = 1;
});
child.on("exit", (code) => {
  if (!code && action === "start") {
    try {
      const names = ["db", "auth", "rest", "kong"].map(
        (service) => `supabase_${service}_shop-pro-v2`,
      );
      const states = execFileSync(
        "docker",
        ["inspect", "--format", "{{.State.Running}}", ...names],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        },
      );
      if (
        states
          .trim()
          .split(/\r?\n/)
          .some((value) => value !== "true")
      )
        throw new Error("Stopped API service");
    } catch {
      console.error(
        "Local API services are not running. Run db:stop, then db:start.",
      );
      process.exitCode = 1;
      return;
    }
  }
  if (code) console.error(redact(errors));
  else console.log(`Local Supabase ${action} completed`);
  process.exitCode = code ?? 1;
});
