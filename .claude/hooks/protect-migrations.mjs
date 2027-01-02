// A migration file that is on main never changes: v2's have run on the live database, v1's are frozen. New files are free
// to change until they reach main. Before Edit and Write this stops the change; after Bash, which can write a file in too
// many ways to read from the command, it looks at the files and says what to put back. Exit code 2 is Claude Code's "no".
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const call = JSON.parse(readFileSync(0, "utf8")), cwd = call.cwd ?? process.cwd();
const git = (dir, ...args) => { const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null; };
const lines = text => (text ?? "").split("\n").filter(Boolean);
const stop = message => { console.error(message); process.exit(2); };
const migration = /(^|\/)supabase\/migrations\/[^/]+\.sql$/i;
const advice = "Migrations on main never change. Write the change as a new migration file with a later timestamp.";
/** The last main this clone knows. Without one, every committed migration counts as on main. */
const mainOf = root => ["origin/main", "main"].find(ref => git(root, "rev-parse", "-q", "--verify", `${ref}^{commit}`)) ?? "HEAD";

if (call.hook_event_name === "PostToolUse") {
  // The command may have been run from outside the project, so the project itself is always looked at too.
  const roots = new Set([cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean).map(dir => git(dir, "rev-parse", "--show-toplevel")).filter(Boolean));
  const found = [];
  for (const root of roots) {
    const main = mainOf(root);
    const changed = lines(git(root, "diff", "--name-only", "--no-renames", "--diff-filter=MT", main, "--", ":(top,glob)**/supabase/migrations/*.sql"));
    // Only v2's deletions count: removing the v1 app takes its migrations with it. A file that main gained after this branch
    // started is missing here without anyone deleting it, so a missing file counts only if this branch has, or once had, it.
    const missing = lines(git(root, "ls-tree", "-r", "--name-only", "--full-tree", main, "v2/supabase/migrations/")).filter(f => migration.test(f) && !existsSync(join(root, f)));
    const deleted = missing.filter(f => git(root, "cat-file", "-e", `HEAD:${f}`) !== null || git(root, "log", "--full-history", "--diff-filter=D", "-1", "--format=%h", "HEAD", "--", `:(top)${f}`));
    const all = [...changed, ...deleted];
    if (all.length) found.push(`Changed a migration that is already on main: ${all.join(", ")}. Put it back with: git -C "${root}" restore --source=${main} --staged --worktree -- <file>.`);
  }
  if (found.length) stop(`${found.join("\n")} ${advice}`);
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
