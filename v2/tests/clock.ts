// Shared setup (vitest.config.ts): the day screen tests run on.
// The sample shop in src/dev/daily-fixture.ts ends on 20 Dec 2026 and the screens open on "this month", so with the
// real clock these tests fail as soon as that month is over. Here the clock starts at that day and keeps ticking.
// Database and engine tests have no document: they keep the real clock, or name their own day.
export const SHOP_NOW = "2026-12-20T10:30:00Z";

if (typeof document !== "undefined") {
  const Real = Date,
    shift = Real.parse(SHOP_NOW) - Real.now(),
    now = () => Real.now() + shift;
  // Replaced before a test file loads, so vi.useFakeTimers() starts from it and vi.useRealTimers() comes back to it.
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new Real(now()).toString(),
    get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
  });
}
