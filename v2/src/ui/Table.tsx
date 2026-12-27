import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import type { ReactNode } from "react";
import { Empty } from "./Empty";
/** How a column appears on phones, where rows become compact list items. */
export type MobileRole = "title" | "value" | "meta" | "action" | "hide";
type Column<T> = {
  key: keyof T;
  label: string;
  numeric?: boolean;
  render?: (row: T) => ReactNode;
  /** Phone layout. Defaults: first column is the title, the last numeric column the value, the rest hidden. */
  mobile?: MobileRole;
  /** Short prefix shown before a meta value on phones, e.g. "On hand". */
  mobileLabel?: string;
};
export function mobileRoles(columns: { numeric?: boolean; mobile?: MobileRole }[]): MobileRole[] {
  const roles = columns.map(c => c.mobile);
  if (!roles.includes("title")) { const i = roles.findIndex(r => r === undefined); if (i >= 0) roles[i] = "title"; }
  if (!roles.includes("value")) {
    for (let i = columns.length - 1; i >= 0; i--) if (columns[i]!.numeric && roles[i] === undefined) { roles[i] = "value"; break; }
  }
  return roles.map(r => r ?? "hide");
}
export function Table<
  T extends { id: string; rowKind?: "subtotal" | "final" },
>({
  data,
  columns,
  onRowClick,
  label = "Entries",
  virtualize = false,
  empty = "No entries in this period",
}: {
  data: T[];
  columns: Column<T>[];
  onRowClick?: (row: T) => void;
  label?: string;
  virtualize?: boolean;
  /** What an empty table says, in the page's own words ("No advances"). */
  empty?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const virtualized = virtualize || data.length > 200;
  // A long list scrolls with the page, as a short one does: no second scroll bar inside the first.
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!virtualized) return;
    const measure = () => { if (ref.current) setTop(Math.round(ref.current.getBoundingClientRect().top + window.scrollY)); };
    measure(); window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [virtualized, data]);
  const virtual = useWindowVirtualizer({ count: data.length, scrollMargin: top,
    estimateSize: () => 44, overscan: 12, enabled: virtualized });
  const items = virtualized ? virtual.getVirtualItems() : data.map((_, index) => ({ index, key: index, start: 0, end: 0 }));
  const first = items[0], last = items.at(-1);
  // TanStack Table only needs to materialize the visible window. Building 10k
  // row/cell models before virtualizing defeats the search rendering budget.
  const visible = useMemo(() => virtualized ? data.slice(first?.index ?? 0, (last?.index ?? -1) + 1) : data,
    [data, virtualized, first?.index, last?.index]);
  const defs = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((c, index) => ({
        id: `${String(c.key)}:${index}`,
        accessorFn: (r) => r[c.key],
        header: c.label,
        cell: (context) =>
          c.render
            ? c.render(context.row.original)
            : String(context.getValue() ?? ""),
      })),
    [columns],
  );
  const table = useReactTable({
    data: visible,
    columns: defs,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (r) => r.id,
  });
  const rows = table.getRowModel().rows;
  const roles = useMemo(() => mobileRoles(columns), [columns]);
  if (!data.length) return <Empty title={empty} />;
  return (
    <div
      className={`table-scroll${virtualized ? " virtual" : ""}`}
      ref={ref}
    >
      <table aria-label={label} aria-rowcount={data.length + 1} data-mobile="list">
        <thead>
          {table.getHeaderGroups().map((g) => (
            <tr key={g.id}>
              {g.headers.map((h, i) => (
                <th
                  key={h.id}
                  scope="col"
                  className={columns[i]?.numeric ? "numeric" : ""}
                >
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {virtualized && first && first.start > top && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                style={{ height: first.start - top, padding: 0 }}
              />
            </tr>
          )}
          {items.map((item, localIndex) => {
            const row = rows[virtualized ? localIndex : item.index];
            return (
              row && (
                <tr
                  key={row.id}
                  data-index={item.index}
                  ref={virtualized ? virtual.measureElement : undefined}
                  aria-rowindex={item.index + 2}
                  className={`${row.original.rowKind ?? ""} ${onRowClick ? "clickable" : ""}`}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={() => onRowClick?.(row.original)}
                  onKeyDown={(e) => {
                    // A button inside the row does its own work; the row answers only when it has the focus itself.
                    if (e.target !== e.currentTarget) return;
                    if (onRowClick && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onRowClick(row.original);
                    }
                  }}
                >
                  {row.getVisibleCells().map((c, i) => (
                    <td
                      key={c.id}
                      data-label={columns[i]?.label}
                      data-m={roles[i]}
                      data-ml={columns[i]?.mobileLabel}
                      className={columns[i]?.numeric ? "numeric" : ""}
                    >
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              )
            );
          })}
          {virtualized && last && virtual.getTotalSize() > last.end - top && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                style={{
                  height: virtual.getTotalSize() - (last.end - top),
                  padding: 0,
                }}
              />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
