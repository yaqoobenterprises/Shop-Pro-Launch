// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Table } from "../src/ui/Table";
afterEach(cleanup);
it.each(["Enter", " "])("%s on a button inside a row does the button's work, not the row's", key => {
  const open = vi.fn();
  render(
    <Table
      data={[{ id: "1", name: "Ahmed" }]}
      columns={[
        {
          key: "name",
          label: "Name",
          render: r => (
            <>
              <span>{r.name}</span>
              <button type="button">Receive</button>
            </>
          ),
        },
      ]}
      onRowClick={open}
    />,
  );
  // The browser itself turns the key into a click on the button, unless the row stops it.
  expect(fireEvent.keyDown(screen.getByRole("button", { name: "Receive" }), { key })).toBe(true);
  expect(open).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(screen.getByText("Ahmed").closest("tr")!, { key })).toBe(false);
  expect(open).toHaveBeenCalledTimes(1);
});
