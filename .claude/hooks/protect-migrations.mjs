// Migration files that are on main have run on the live database, so they never change. New files are free to change
// until they reach main. Before Edit and Write this stops the change; after Bash, which can write a file in too many
// ways to read from the command, it looks at the files and says what to put back. Exit code 2 is Claude Code's "no".
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const call = JSON.parse(readFileSync(0, "utf8")), cwd = call.cwd ?? process.cwd();
const git = (dir, ...args) => { const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null; };
const stop = message => { console.error(message); process.exit(2); };
const migration = /(^|\/)supabase\/migrations\/[^/]+\.sql$/i;
const advice = "It has already run on the live database. Write the change as a new migration file with a later timestamp.";
/** The last main this clone knows. Without one, every committed migration counts as live. */
const mainOf = root => ["origin/main", "main"].find(ref => git(root, "rev-parse", "-q", "--verify", `${ref}^{commit}`)) ?? "HEAD";

if (call.hook_event_name === "PostToolUse") {
  const root = git(cwd, "rev-parse", "--show-toplevel");
  if (!root) process.exit(0);
  const main = mainOf(root), paths = [":(glob)**/supabase/migrations/*.sql"];
  // A file main gained after this branch started is missing here without anyone deleting it, so deletions are counted from the fork.
  const fork = git(root, "merge-base", "HEAD", main) ?? main;
  const list = (from, filter) => (git(root, "diff", "--name-only", "--no-renames", `--diff-filter=${filter}`, from, "--", ...paths) ?? "").split("\n").filter(Boolean);
  const changed = [...new Set([...list(main, "M"), ...list(fork, "D").filter(f => git(root, "cat-file", "-e", `${main}:${f}`) !== null)])];
  if (changed.length) stop(`Changed a migration that is already on main: ${changed.join(", ")}. Put it back with: git restore --source=${main} --staged --worktree -- <file>. ${advice}`);
} else {
  const path = call.tool_input?.file_path;
  if (!path) process.exit(0);
  // Follow links, so another name for the same file is not a way round.
  let file = resolve(cwd, path);
  file = existsSync(file) ? realpathSync(file) : existsSync(dirname(file)) ? join(realpathSync(dirname(file)), basename(file)) : file;
  const root = git(dirname(file), "rev-parse", "--show-toplevel");
  if (!root) process.exit(0);
  const name = relative(realpathSync(root), file).split(sep).join("/");
  if (migration.test(name) && git(root, "cat-file", "-e", `${mainOf(root)}:${name}`) !== null) stop(`Blocked: ${name} is already on main. ${advice}`);
}
