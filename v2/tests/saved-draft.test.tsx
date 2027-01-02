// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { closeNewEntry, openNewEntry } from "../src/app/daily/new-entry";
import { draftsOf } from "../src/app/daily/saved-draft";
import { freshDraft } from "../src/app/daily/draft";
import { Later, screen as warmScreen, useWarmScreens } from "../src/app/screen";
import { draftsKey } from "../src/data/drafts-key";
import { deleteLocalStores } from "../src/data/store";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { sampleBook } from "../src/dev/daily-fixture";
import fixture from "../src/dev/shell-fixture.json";

const stops: (() => void)[] = [];
beforeAll(async () => {
  configure({ asyncUtilTimeout: 5000 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  await Promise.all([import("../src/app/pages/EntryPage"), import("../src/app/daily/NewEntryDrawer")]);
});
const leave = () => {
  act(() => closeNewEntry());
  cleanup();
  stops
    .splice(0)
    .reverse()
    .forEach(f => f());
};
afterEach(() => {
  leave();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function mount(address = "entry") {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const [path, search = ""] = address.split("?");
  history.replaceState(null, "", `/dev/shell?screen=${path}${search ? `&${search}` : ""}`);
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={runtime} router={router} />);
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  if (path === "entry") await amount();
  return {
    router,
    writes: runtime.workspace$.getSnapshot().book!,
    store: runtime.workspace$.getSnapshot().store!,
  };
}
const amount = () => screen.findByLabelText("Amount", { exact: true }) as Promise<HTMLInputElement>;
const type = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label, { exact: true }), { target: { value } });
const kept = () =>
  Object.keys(
    JSON.parse(
      (Object.entries({ ...localStorage }).find(([k]) => k.startsWith("v2-drafts:"))?.[1] as string) ?? "{}",
    ) as object,
  );

it("a form left before posting is there again, says so, and can be started fresh", async () => {
  await mount();
  await type("Amount", "1550");
  leave();
  await mount();
  expect((await amount()).value).toBe("1550");
  expect(await screen.findByText("This entry was not posted yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
  await waitFor(async () => expect((await amount()).value).toBe(""));
  expect(screen.queryByText("This entry was not posted yet")).toBeNull();
  expect(kept()).toEqual([]);
});
it("posting clears it, so the next visit starts empty and nothing is posted twice", async () => {
  const s = await mount();
  await type("Amount", "1550");
  expect(kept()).toEqual(["sale"]);
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await screen.findByRole("button", { name: "Undo" });
  expect(s.store.getSnapshot().outbox).toHaveLength(1);
  await waitFor(() => expect(kept()).toEqual([]));
  leave();
  await mount();
  expect((await amount()).value).toBe("");
});
it("changing the type takes the amount along and leaves no second copy to post by mistake", async () => {
  const s = await mount();
  await type("Amount", "700");
  await act(async () => s.router.navigate("/entry?kind=expense"));
  await waitFor(async () => expect((await amount()).value).toBe("700"));
  await waitFor(() => expect(kept()).toEqual(["expense"]));
  leave();
  await mount();
  await screen
    .findByRole("radio", { name: "Expense", checked: true })
    .catch(() => screen.findByRole("tab", { name: "Expense", selected: true }));
  expect((await amount()).value).toBe("700");
});
it("the New entry window keeps the form when it is closed by accident, and Cancel throws it away", async () => {
  await mount("overview");
  act(() => openNewEntry());
  const open = () => screen.findByRole("dialog", { name: "New entry" });
  fireEvent.change(within(await open()).getByLabelText("Amount", { exact: true }), {
    target: { value: "300" },
  });
  fireEvent.keyDown(await open(), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  act(() => openNewEntry());
  expect((within(await open()).getByLabelText("Amount", { exact: true }) as HTMLInputElement).value).toBe(
    "300",
  );
  fireEvent.click(within(await open()).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  act(() => openNewEntry());
  expect((within(await open()).getByLabelText("Amount", { exact: true }) as HTMLInputElement).value).toBe("");
});
it("a form a link filled in shows the link's values, never an older unfinished form", async () => {
  await mount("entry?kind=receive");
  await type("Amount", "900");
  leave();
  const person = [...sampleBook().people.values()].find(p => p.kind === "customer")!;
  await mount(`entry?kind=receive&person=${person.id}`);
  expect((await amount()).value).toBe("");
  expect(kept()).toEqual(["receive"]);
});
it("a kept form is checked against the books, forgotten after a week, and dropped once its entry is saved", () => {
  const book = sampleBook(),
    state = { meta: { userId: "u", orgId: "o" }, entries: [] as { id: string }[], outbox: [] };
  let now = 1_000_000;
  const drafts = draftsOf({ getSnapshot: () => state } as never, () => now),
    customer = [...book.people.values()].find(p => p.kind === "customer")!,
    q = {
      ...freshDraft(book, "sale"),
      amount: "500",
      method: "bank" as const,
      account: "closed-bank",
      person: customer.id,
      category: "gone",
    };
  drafts.keep(q, "2026-12-01");
  const back = drafts.restore(book, "sale")!;
  expect(back).toMatchObject({
    amount: "500",
    method: "cash",
    account: book.roleAccount("cash").id,
    person: customer.id,
  });
  expect(back.category).not.toBe("gone");
  expect(back.id).not.toBe(q.id);
  customer.archived_at = "2026-12-02T00:00:00Z";
  expect(drafts.restore(book, "sale")!.person).toBe("");
  customer.archived_at = null;
  // "Today" when it was left is today when it comes back; a day that was picked stays.
  drafts.keep({ ...q, date: "2026-12-01" }, "2026-12-01");
  expect(drafts.restore(book, "sale")!.date).toBe(book.today);
  drafts.keep({ ...q, date: "2026-11-20" }, "2026-12-01");
  expect(drafts.restore(book, "sale")!.date).toBe("2026-11-20");
  state.entries = [{ id: q.id }];
  expect(drafts.latest()).toBeNull();
  expect(drafts.restore(book, "sale")).toBeNull();
  state.entries = [];
  drafts.keep(q, "2026-12-01");
  now += 8 * 24 * 60 * 60 * 1000;
  expect(drafts.restore(book, "sale")).toBeNull();
});
it("removing a person's data from the device takes their unfinished forms along, and nobody else's", async () => {
  localStorage.setItem(draftsKey(fixture.userId, "a"), "{}");
  localStorage.setItem(draftsKey("someone", "a"), "{}");
  await deleteLocalStores(fixture.userId);
  expect(Object.keys(localStorage)).toEqual([draftsKey("someone", "a")]);
});
it("a screen loaded beforehand opens at once, and a slow one shows an outline only after a moment", async () => {
  vi.useFakeTimers();
  const Page = warmScreen(async () => ({ default: () => <h1>Ready screen</h1> })),
    Slow = warmScreen(() => new Promise(() => {}));
  function Host() {
    useWarmScreens(true);
    return null;
  }
  const host = render(<Host />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  host.unmount();
  render(
    <Suspense fallback={<p>Outline</p>}>
      <Page />
    </Suspense>,
  );
  expect(screen.getByText("Ready screen")).toBeTruthy();
  cleanup();
  render(
    <Suspense
      fallback={
        <Later>
          <p>Outline</p>
        </Later>
      }
    >
      <Slow />
    </Suspense>,
  );
  expect(screen.queryByText("Outline")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(151);
  });
  expect(screen.getByText("Outline")).toBeTruthy();
});
