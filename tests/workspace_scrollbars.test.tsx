import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCROLLBAR_IDLE_MS, useWorkspaceScrollbars } from "../src/hooks/useWorkspaceScrollbars";

describe("Workspace native scrollbar visibility", () => {
  let region: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    region = document.createElement("main");
    region.id = "main-content";
    document.body.append(region);
  });
  afterEach(() => {
    region.remove();
    vi.useRealTimers();
  });
  it("reveals on scroll, resets the idle delay and hides without changing element sizing", () => {
    const { unmount } = renderHook(useWorkspaceScrollbars);
    const initialStyle = region.getAttribute("style");
    act(() => region.dispatchEvent(new Event("scroll")));
    expect(region).toHaveAttribute("data-scrollbar-active");
    act(() => vi.advanceTimersByTime(SCROLLBAR_IDLE_MS - 100));
    act(() => region.dispatchEvent(new Event("scroll")));
    act(() => vi.advanceTimersByTime(200));
    expect(region).toHaveAttribute("data-scrollbar-active");
    act(() => vi.advanceTimersByTime(SCROLLBAR_IDLE_MS));
    expect(region).not.toHaveAttribute("data-scrollbar-active");
    expect(region.getAttribute("style")).toBe(initialStyle);
    unmount();
  });
  it("keeps the scrollbar discoverable near an edge and clears attributes on exit", () => {
    const { unmount } = renderHook(useWorkspaceScrollbars);
    Object.defineProperty(region, "scrollHeight", { configurable:true, value: 1000 });
    Object.defineProperty(region, "clientHeight", { configurable:true, value: 400 });
    region.getBoundingClientRect = () => ({ left: 0, right: 600, top: 0, bottom: 400, width: 600, height: 400, x: 0, y: 0, toJSON: () => ({}) });
    region.dispatchEvent(new MouseEvent("pointermove", { bubbles:true, clientX: 598, clientY: 100 }));
    expect(region).toHaveAttribute("data-scrollbar-edge");
    region.dispatchEvent(new MouseEvent("pointermove", { bubbles:true, clientX: 300, clientY: 100 }));
    expect(region).not.toHaveAttribute("data-scrollbar-edge");
    region.dispatchEvent(new Event("scroll"));
    unmount();
    expect(region).not.toHaveAttribute("data-scrollbar-active");
    expect(region).not.toHaveAttribute("data-scrollbar-edge");
    expect(vi.getTimerCount()).toBe(0);
  });
});
