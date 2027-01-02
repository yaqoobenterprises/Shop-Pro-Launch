// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { guard, LANDING } from "../src/app/App";
import config from "../vercel.json" with { type: "json" };

const ref = /https:\/\/([a-z0-9]{20})\.supabase\.co/.exec(JSON.stringify(config))![1]!;
const script = (name: string) => readFileSync(`public/${name}`, "utf8");
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});
function run(name: string, path: string) {
  const replace = vi.fn();
  vi.stubGlobal("location", { pathname: path, search: "", hostname: "shop-pro-launch.vercel.app", replace });
  new Function(script(name))();
  return replace;
}
const session = (key: string) =>
  localStorage.setItem(key, JSON.stringify({ refresh_token: "r", user: { id: "u" } }));

it("both public scripts check exactly this project's sign-in key", () => {
  for (const name of ["root-route.js", "landing-auth.js"])
    expect(script(name)).toContain(`sb-${ref}-auth-token`);
});
it("a leftover v1 sign-in from another project still sends the root to the landing page", () => {
  session("sb-xarbzazjzcaezcpstiga-auth-token");
  expect(run("root-route.js", "/")).toHaveBeenCalledWith("/welcome");
  expect(run("landing-auth.js", "/welcome")).not.toHaveBeenCalled();
});
it("this project's sign-in goes to the books, from the root and from the landing page", () => {
  session(`sb-${ref}-auth-token`);
  expect(run("root-route.js", "/")).not.toHaveBeenCalled();
  expect(run("landing-auth.js", "/welcome")).toHaveBeenCalledWith("/overview");
});
it("in the app, the root sends a signed-out visitor to the landing page and a signed-in one to Overview", () => {
  expect(guard("/", "", "starting", false)).toBeNull();
  expect(guard("/", "", "signed-out", false)).toBe(LANDING);
  expect(guard("/", "", "ready", true)).toBe("/overview");
  expect(guard("/overview", "", "signed-out", false)).toBe("/sign-in?next=%2Foverview");
});
