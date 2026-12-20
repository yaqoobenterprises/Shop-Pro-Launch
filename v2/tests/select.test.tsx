// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Field } from "../src/ui/Field";
import { Select } from "../src/ui/Select";
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.setPointerCapture = vi.fn();
});
afterEach(cleanup);
const options = [
  { value: "sale", label: "Sale" },
  { value: "purchase", label: "Purchase" },
  { value: "expense", label: "Expense" },
  { value: "archived", label: "Archived", disabled: true },
];
it("Select opens, chooses and restores focus using only the keyboard", async () => {
  const user = userEvent.setup(),
    change = vi.fn();
  render(
    <Field label="Entry type">
      <Select defaultValue="sale" options={options} onValueChange={change} />
    </Field>,
  );
  const trigger = screen.getByRole("combobox");
  expect(screen.getByLabelText("Entry type")).toBe(trigger);
  await user.tab();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("listbox")).toBeTruthy();
  expect(
    screen.getByRole("option", { name: "Sale" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(
    screen.getByRole("option", { name: "Sale" }).querySelector("svg"),
  ).not.toBeNull();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(change).toHaveBeenLastCalledWith("purchase");
  expect(trigger.textContent).toBe("Purchase");
  expect(document.activeElement).toBe(trigger);
  await user.keyboard("{Enter}ex{Enter}");
  expect(change).toHaveBeenLastCalledWith("expense");
  await user.keyboard("{Enter}{ArrowDown}{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(change).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(trigger);
});
it("disabled Select cannot open or emit; Field errors reach its trigger", async () => {
  const user = userEvent.setup(),
    change = vi.fn();
  render(
    <>
      <Field label="Entry type" error="Choose an entry type">
        <Select disabled options={options} onValueChange={change} />
      </Field>
      <button>Next</button>
    </>,
  );
  const trigger = screen.getByRole("combobox");
  expect(trigger.getAttribute("aria-invalid")).toBe("true");
  expect(trigger.getAttribute("aria-describedby")).toBe(
    screen.getByRole("alert").id,
  );
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Next" }),
  );
  await user.click(trigger);
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});
