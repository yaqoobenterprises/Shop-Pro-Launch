import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { BookStore, applyPage } from "../src/data/book-store";
import { openLocalStore } from "../src/data/store";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import { followToday, freshDraft } from "../src/app/daily/draft";
import { oldestWaiting, waitingMessage } from "../src/app/waiting";
import { defaultCloseDate } from "../src/app/books/close-date";
import type { OutboxItem } from "../src/data/types";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  vi.useRealTimers();
});
/** 11 pm on 20 Dec in Karachi, with the books open and already synced once. */
async function evening() {
  vi.useFakeTimers({
    toFake: ["Date", "setInterval", "clearInterval"],
    now: new Date("2026-12-20T18:00:00Z"),
  });
  const remote = sampleBook(),
    local = await openLocalStore(crypto.randomUUID(), remote.organization.id, `day-${crypto.randomUUID()}`);
  cleanups.push(() => local.close());
  await local.update(s => applyPage(s, bookPage(remote)));
  const store = new BookStore(
    local,
    () => {},
    () => false,
  );
  cleanups.push(() => store.dispose());
  await local.update(() => {});
  return { local, store };
}
it("moves to the new day while the app stays open and nothing else changes", async () => {
  const { store } = await evening(),
    before = store.getSnapshot()!,
    heard = vi.fn();
  cleanups.push(store.subscribe(heard));
  expect(before.today).toBe("2026-12-20");
  vi.advanceTimersByTime(59 * 60_000);
  expect(heard).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2 * 60_000);
  expect(store.getSnapshot()!.today).toBe("2026-12-21");
  expect(heard).toHaveBeenCalledTimes(1);
  // Only the day moved: every row is the same object, so lists do not flash.
  expect([...store.getSnapshot()!.entries.values()][0]).toBe([...before.entries.values()][0]);
});
it("an ordinary sync after midnight also moves the day", async () => {
  const { local, store } = await evening();
  vi.setSystemTime(new Date("2026-12-21T04:00:00Z"));
  await local.update(state => {
    state.meta.synced_at = new Date().toISOString();
  });
  expect(store.getSnapshot()!.today).toBe("2026-12-21");
});
it("a computer waking from sleep knows the day at the moment of posting", async () => {
  const { store } = await evening(),
    q = freshDraft(store.getSnapshot()!);
  vi.setSystemTime(new Date("2026-12-21T04:00:00Z"));
  expect(followToday(q, "2026-12-20", store.today()).date).toBe("2026-12-21");
  expect(followToday({ ...q, date: "2026-12-18" }, "2026-12-20", store.today()).date).toBe("2026-12-18");
});
it("stops watching the day once disposed", async () => {
  const { store } = await evening();
  store.dispose();
  vi.advanceTimersByTime(3 * 3600_000);
  expect(store.getSnapshot()!.today).toBe("2026-12-20");
});
it("suggests closing the books through the end of last month, never today", () => {
  expect(defaultCloseDate("2026-12-21", null)).toBe("2026-11-30");
  expect(defaultCloseDate("2027-01-01", null)).toBe("2026-12-31");
  expect(defaultCloseDate("2028-03-15", "2027-12-31")).toBe("2028-02-29");
  expect(defaultCloseDate("2026-12-21", "2026-12-10")).toBe("2026-12-10");
});
it("warns only about work that has waited two hours, and never about refused entries", () => {
  const now = Date.parse("2026-12-21T09:00:00Z");
  const item = (created_at: string, status: OutboxItem["status"] = "queued") =>
    ({ created_at, status }) as OutboxItem;
  expect(oldestWaiting([item("2026-12-21T07:30:00Z")], now)).toBeNull();
  expect(oldestWaiting([item("2026-12-20T07:00:00Z", "rejected")], now)).toBeNull();
  const waiting = oldestWaiting([item("2026-12-21T06:30:00Z"), item("2026-12-21T08:59:00Z")], now)!;
  expect(waiting).toEqual({ count: 2, since: "2026-12-21T06:30:00Z" });
  expect(waitingMessage(waiting, now)).toBe(
    "2 changes are only on this device since 11:30 am. Connect to the internet, and don't clear this browser's data until they sync.",
  );
  expect(waitingMessage({ count: 1, since: "2026-12-20T06:30:00Z" }, now)).toContain(
    "1 change is only on this device since 20 Dec, 11:30 am.",
  );
});
