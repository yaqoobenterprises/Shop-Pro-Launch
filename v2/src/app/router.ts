import { Atom } from "../data/observable";
export const pages = [
  ["overview", "Overview", "Daily"],
  ["entry", "Quick entry", "Daily"],
  ["transactions", "Transactions", "Daily"],
  ["people", "People", "Daily"],
  ["items", "Items", "Daily"],
  ["receivables", "Receivables", "Books"],
  ["payables", "Payables", "Books"],
  ["journal", "Journal", "Books"],
  ["ledger", "Ledger", "Books"],
  ["accounts", "Chart of accounts", "Books"],
  ["profit", "Profit account", "Results"],
  ["balance", "Balance sheet", "Results"],
  ["settings", "Settings", ""],
] as const;
export const publicPages = new Set(["/sign-in", "/sign-up", "/verify", "/forgot"]);
export function safeNext(value: string | null, origin = window.location.origin): string {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/overview";
  try {
    const url = new URL(value, origin);
    return url.origin === origin ? url.pathname + url.search : "/overview";
  } catch {
    return "/overview";
  }
}
export interface Route {
  path: string;
  search: string;
  key: string;
  scroll: [number, number];
  pop: boolean;
}
export class Router extends Atom<Route> {
  private positions = new Map<string, [number, number]>();
  constructor(private browser: Window = window) {
    const key = browser.history.state?.shopProKey ?? crypto.randomUUID();
    super({
      path: browser.location.pathname,
      search: browser.location.search,
      key,
      scroll: browser.history.state?.scroll ?? [0, 0],
      pop: false,
    });
    browser.history.scrollRestoration = "manual";
    browser.history.replaceState({ ...browser.history.state, shopProKey: key }, "");
    browser.addEventListener("popstate", this.pop);
    browser.addEventListener("scroll", this.save, { passive: true });
  }
  private save = () => {
    const scroll: [number, number] = [this.browser.scrollX, this.browser.scrollY];
    this.positions.set(this.getSnapshot().key, scroll);
    this.browser.history.replaceState({ ...this.browser.history.state, scroll }, "");
  };
  private pop = () => {
    const old = this.getSnapshot();
    this.positions.set(old.key, [this.browser.scrollX, this.browser.scrollY]);
    const key = this.browser.history.state?.shopProKey ?? crypto.randomUUID();
    this.set({
      path: this.browser.location.pathname,
      search: this.browser.location.search,
      key,
      scroll: this.positions.get(key) ?? this.browser.history.state?.scroll ?? [0, 0],
      pop: true,
    });
  };
  navigate = (path: string, replace = false) => {
    const destination = safeNext(path, this.browser.location.origin);
    if (destination === this.getSnapshot().path + this.getSnapshot().search) return;
    this.save();
    const key = crypto.randomUUID();
    this.browser.history[replace ? "replaceState" : "pushState"](
      { shopProKey: key, scroll: [0, 0] },
      "",
      destination,
    );
    this.set({
      path: this.browser.location.pathname,
      search: this.browser.location.search,
      key,
      scroll: [0, 0],
      pop: false,
    });
  };
  restore() {
    this.browser.scrollTo(...this.getSnapshot().scroll);
  }
  dispose() {
    this.browser.removeEventListener("popstate", this.pop);
    this.browser.removeEventListener("scroll", this.save);
  }
}
