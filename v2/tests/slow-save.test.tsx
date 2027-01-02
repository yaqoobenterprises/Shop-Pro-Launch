// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SyncIndicator } from "../src/app/SyncIndicator";
import type { SyncStatus } from "../src/data/status";

let status: SyncStatus;
vi.mock("../src/data/hooks", () => ({
  useSync: () => status,
  useRejected: () => [],
  useBook: () => null,
  useWorkspace: () => ({}),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("says what it is doing when an old change takes long, and only then", () => {
  vi.useFakeTimers();
  status = { state: "syncing", pending: 1, rejected: 0, reworking: "a" };
  const view = render(<SyncIndicator />);
  const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  pass(2900);
  expect(screen.getByText("Syncing…")).toBeTruthy();
  pass(200);
  expect(screen.getByText("Working out later entries…")).toBeTruthy();
  // The next one starts from the beginning.
  status = { ...status, reworking: "b" };
  view.rerender(<SyncIndicator />);
  expect(screen.getByText("Syncing…")).toBeTruthy();
  // A new entry of today that takes long is only a slow connection.
  status = { state: "syncing", pending: 1, rejected: 0 };
  view.rerender(<SyncIndicator />);
  pass(10000);
  expect(screen.getByText("Syncing…")).toBeTruthy();
});
