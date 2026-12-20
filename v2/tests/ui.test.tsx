// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AmountInput } from "../src/ui/AmountInput";
import { Field } from "../src/ui/Field";
import { Picker } from "../src/ui/Picker";
import { Drawer } from "../src/ui/Drawer";
import { Button } from "../src/ui/Button";
import { Toast, toast } from "../src/ui/Toast";
import { Donut } from "../src/ui/Donut";
import { BarChart } from "../src/ui/BarChart";
import { Skeleton } from "../src/ui/Skeleton";
import { useTheme } from "../src/lib/useTheme";
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
describe("UI keyboard and feedback behavior", () => {
  it("AmountInput emits exact paisa, formats on blur, and exposes invalid input", async () => {
    const user = userEvent.setup(),
      change = vi.fn();
    render(
      <Field label="Amount">
        <AmountInput onValueChange={change} />
      </Field>,
    );
    const input = screen.getByLabelText("Amount");
    await user.type(input, "0.1+0.2");
    await user.tab();
    expect(change).toHaveBeenCalledWith(30);
    expect((input as HTMLInputElement).value).toBe("0.30");
    await user.clear(input);
    await user.type(input, "12..3");
    await user.tab();
    expect(screen.getByRole("alert").textContent).toBe("Enter an amount");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("Picker supports type, arrows, Enter, Escape and returns focus using only the keyboard", async () => {
    const user = userEvent.setup(),
      change = vi.fn();
    render(
      <Picker
        label="Choose customer"
        onValueChange={change}
        options={[
          { value: "one", label: "Kashif Property Dealer" },
          { value: "two", label: "Kashif Traders" },
          { value: "three", label: "Adeel Traders" },
        ]}
      />,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    await user.type(screen.getByRole("combobox"), "Kashif");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(change).toHaveBeenCalledWith("two");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("combobox")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose customer" }),
    );
  });
  it("Drawer traps focus, closes with Escape, and returns focus to its trigger", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button>Outside</button>
        <Drawer
          title="Entry #482"
          trigger={<Button>Open drawer</Button>}
          footer={<Button>Save entry</Button>}
        >
          <button>Inside</button>
        </Drawer>
      </>,
    );
    await user.click(screen.getByText("Open drawer"));
    const dialog = screen.getByRole("dialog");
    await user.click(screen.getByText("Save entry"));
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByText("Open drawer").closest("button"),
    );
  });
  it("Toast Undo calls back and dismisses the message", async () => {
    const user = userEvent.setup(),
      undo = vi.fn();
    render(<Toast />);
    const dismiss = toast("Entry deleted", { label: "Undo", onClick: undo });
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText("Entry deleted")).toBeNull());
    dismiss();
  });
  it("Donut and BarChart expose empty states with no data", () => {
    render(
      <>
        <Donut items={[]} />
        <BarChart rows={[]} />
      </>,
    );
    expect(screen.getByText("No balance yet")).toBeTruthy();
    expect(screen.getByText("No entries in this period")).toBeTruthy();
  });
  it("Skeleton waits 150 ms before becoming visible", () => {
    vi.useFakeTimers();
    const { container } = render(<Skeleton />);
    const block = container.firstElementChild as HTMLElement;
    expect(block.style.visibility).toBe("hidden");
    act(() => vi.advanceTimersByTime(149));
    expect(block.style.visibility).toBe("hidden");
    act(() => vi.advanceTimersByTime(1));
    expect(block.style.visibility).toBe("visible");
  });
  it("Toast dismisses after exactly five seconds", () => {
    vi.useFakeTimers();
    render(<Toast />);
    let dismiss: () => void = () => {};
    act(() => {
      dismiss = toast("Saved");
    });
    expect(screen.getByText("Saved")).toBeTruthy();
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByText("Saved")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("Saved")).toBeNull();
    dismiss();
  });
  it("theme defaults to system, persists explicit choices, and tolerates blocked storage", () => {
    const { result } = renderHook(useTheme);
    expect(result.current.theme).toBe("system");
    act(() => result.current.setTheme("dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("shop-pro-theme")).toBe("dark");
    act(() => result.current.setTheme("system"));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    expect(() => act(() => result.current.setTheme("light"))).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
