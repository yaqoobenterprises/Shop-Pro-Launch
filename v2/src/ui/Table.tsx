import { useMemo, useRef } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ReactNode } from "react";
import { Empty } from "./Empty";
type Column<T> = {
  key: keyof T;
  label: string;
  numeric?: boolean;
  render?: (row: T) => ReactNode;
};
export function Table<
  T extends { id: string; rowKind?: "subtotal" | "final" },
>({
  data,
  columns,
  onRowClick,
  label = "Entries",
}: {
  data: T[];
  columns: Column<T>[];
  onRowClick?: (row: T) => void;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const defs = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((c) => ({
        id: String(c.key),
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
    data,
    columns: defs,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (r) => r.id,
  });
  const rows = table.getRowModel().rows,
    virtual = useVirtualizer({
      count: rows.length,
      getScrollElement: () => ref.current,
      estimateSize: () => 44,
      overscan: 8,
      enabled: rows.length > 200,
    });
  if (!rows.length) return <Empty title="No entries in this period" />;
  const items =
    rows.length > 200
      ? virtual.getVirtualItems()
      : rows.map((_, index) => ({ index, key: index, start: 0, end: 0 }));
  const first = items[0],
    last = items.at(-1);
  return (
    <div
      className="table-scroll"
      ref={ref}
      style={rows.length > 200 ? { maxHeight: 352 } : undefined}
    >
      <table aria-label={label} aria-rowcount={rows.length + 1}>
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
          {rows.length > 200 && first && first.start > 0 && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                style={{ height: first.start, padding: 0 }}
              />
            </tr>
          )}
          {items.map((item) => {
            const row = rows[item.index];
            return (
              row && (
                <tr
                  key={row.id}
                  aria-rowindex={item.index + 2}
                  className={`${row.original.rowKind ?? ""} ${onRowClick ? "clickable" : ""}`}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={() => onRowClick?.(row.original)}
                  onKeyDown={(e) => {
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
                      className={columns[i]?.numeric ? "numeric" : ""}
                    >
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              )
            );
          })}
          {rows.length > 200 && last && virtual.getTotalSize() > last.end && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                style={{
                  height: virtual.getTotalSize() - last.end,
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
