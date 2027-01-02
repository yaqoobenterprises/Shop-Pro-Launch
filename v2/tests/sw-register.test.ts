// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { registerServiceWorker } from "../src/sw/register";
import * as toasts from "../src/ui/Toast";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeWorker(controller: object | null, waiting: { postMessage: (m: unknown) => void } | null) {
  const listeners: Record<string, () => void> = {};
  const registration = {
    waiting,
    installing: null,
    update: vi.fn(async () => undefined),
    addEventListener: vi.fn(),
  };
  const sw = {
    controller,
    register: vi.fn(async () => registration),
    addEventListener: (type: string, fn: () => void) => {
      listeners[type] = fn;
    },
  };
  vi.stubGlobal("navigator", { serviceWorker: sw });
  return { sw, registration, listeners };
}

it("opens without service worker support", async () => {
  vi.stubGlobal("navigator", {});
  await expect(registerServiceWorker()).resolves.toBeUndefined();
});
it("a refused registration never stops the app from opening", async () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("navigator", {
    serviceWorker: {
      register: async () => {
        throw new Error("denied");
      },
    },
  });
  await expect(registerServiceWorker()).resolves.toBeUndefined();
  expect(warning).toHaveBeenCalledOnce();
});
it("registers /sw.js for the whole site, bypassing the HTTP cache for update checks", async () => {
  const { sw } = fakeWorker(null, null);
  await registerServiceWorker();
  expect(sw.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
});
it("a first install offers nothing: there is no older version to replace", async () => {
  const spy = vi.spyOn(toasts, "toast");
  fakeWorker(null, { postMessage: vi.fn() });
  await registerServiceWorker();
  expect(spy).not.toHaveBeenCalled();
});
it("a waiting update offers Reload once, and only that click activates it and reloads", async () => {
  const spy = vi.spyOn(toasts, "toast");
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const waiting = { postMessage: vi.fn() };
  const { listeners } = fakeWorker({}, waiting);
  await registerServiceWorker();
  expect(spy).toHaveBeenCalledOnce();
  const [message, action, options] = spy.mock.calls[0]!;
  expect(message).toBe("A new version of Shop Pro is ready");
  expect(options).toEqual({ persist: true });
  action!.onClick();
  expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  listeners.controllerchange!();
  listeners.controllerchange!();
  expect(reload).toHaveBeenCalledOnce();
});
it("when another tab switches versions, this tab is asked to reload and is never reloaded by itself", async () => {
  const spy = vi.spyOn(toasts, "toast");
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const { listeners } = fakeWorker({}, { postMessage: vi.fn() });
  await registerServiceWorker();
  listeners.controllerchange!();
  expect(reload).not.toHaveBeenCalled();
  expect(spy.mock.calls.at(-1)![0]).toBe("Shop Pro was updated in another tab");
  spy.mock.calls.at(-1)![1]!.onClick();
  expect(reload).toHaveBeenCalledOnce();
});
