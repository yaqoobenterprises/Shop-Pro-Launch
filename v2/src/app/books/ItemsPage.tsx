import { useState } from "react";
import { useBook } from "../../data/hooks";
import { inventoryReport, stockCardReport, roundedUnitCost } from "../../engine/books-reports";
import { formatQty } from "../../lib/qty";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { KpiStrip } from "../../ui/KpiStrip";
import { Table } from "../../ui/Table";
import { Button } from "../../ui/Button";
import { SearchInput } from "../../ui/Input";
import { Empty } from "../../ui/Empty";
import { Link } from "../navigation";
import { describeEntry } from "../describe";
import { csv, decimalMoney, download } from "../daily/export";
import { ItemDrawer } from "./ItemDrawer";
import { StockDrawer } from "./StockDrawer";
import { OpeningStockDrawer, canAddOpeningStock } from "./OpeningStock";
import {
  Figures,
  HeaderActions,
  ReportNote,
  ReportPeriod,
  usePeriod,
  useQuery,
  money,
  dateLabel,
  EntryNumber,
} from "./common";
export default function ItemsPage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery(),
    period = usePeriod();
  const [edit, setEdit] = useState(false),
    [add, setAdd] = useState(false);
  const id = params.get("id"),
    q = params.get("q") ?? "",
    showArchived = params.get("archived") === "1";
  const report = inventoryReport(book, book.today),
    stock = report.rows.find(r => r.item_id === id),
    item = stock?.item;
  const rows = report.rows
    .filter(r => (showArchived || !r.item.archived_at) && r.item.name.toLowerCase().includes(q.toLowerCase()))
    .map(r => ({ ...r, id: r.item_id }));
  const card = item ? stockCardReport(book, item.id, period.from, period.to) : [];
  const costs = (value: string) => formatMoney(roundedUnitCost(value));
  return (
    <div className="daily-stack">
      <HeaderActions>
        {item ? (
          <>
            <Button onClick={() => setEdit(true)}>Edit item</Button>
            <Link className="button secondary md" href={`/entry?kind=sale&mode=items&item=${item.id}`}>
              Sell
            </Link>
            <Link className="button secondary md" href={`/entry?kind=purchase&item=${item.id}`}>
              Buy
            </Link>
            {canAddOpeningStock(book, item.id) && (
              <Button onClick={() => set({ opening: "1" })}>Add opening stock</Button>
            )}
            <Button variant="primary" onClick={() => set({ adjust: "1" })}>
              Adjust stock
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setAdd(true)}>
            Add item
          </Button>
        )}
      </HeaderActions>
      {id && !item ? (
        <Empty title="This item no longer exists" action={<Link href="/items">Items</Link>} />
      ) : item && stock ? (
        <>
          <Link href="/items">← Items</Link>
          <h2>
            {item.name}
            {item.archived_at ? " · Archived" : ""}
          </h2>
          {item.note && <p className="meta">{item.note}</p>}
          <Figures
            cells={[
              { label: "On hand", value: `${formatQty(stock.qtyMilli)} ${item.unit}` },
              { label: "Avg cost", value: `Rs ${costs(stock.unit_cost)}` },
              { label: "Value", value: money(stock.value) },
              { label: "Sale price", value: money(item.sale_price) },
            ]}
          />
          <ReportNote />
          <div className="daily-toolbar">
            <ReportPeriod />
            <Button
              onClick={() =>
                download(
                  "stock-card.csv",
                  csv([
                    ["Date", "No", "Details", "In", "Out", "Balance", "Value"],
                    ...card.map(r => [
                      r.date,
                      r.entry_no ?? "",
                      r.memo,
                      r.qtyMilli > 0 ? formatQty(r.qtyMilli) : "",
                      r.qtyMilli < 0 ? formatQty(-r.qtyMilli) : "",
                      formatQty(r.runningQtyMilli),
                      decimalMoney(r.running_value),
                    ]),
                  ]),
                )
              }
            >
              CSV
            </Button>
          </div>
          <Card title="Stock card">
            <Table
              label="Stock card"
              data={card}
              onRowClick={r => {
                if (r.entry_id) set({ edit: r.entry_id });
              }}
              columns={[
                { key: "date", label: "Date", mobile: "meta", render: r => dateLabel(r.date) },
                {
                  key: "entry_no",
                  label: "No",
                  render: r => (r.entry_id ? <EntryNumber entry={book.entries.get(r.entry_id)!} /> : null),
                },
                {
                  key: "memo",
                  label: "Details",
                  mobile: "title",
                  render: r =>
                    r.entry_id ? describeEntry(book, book.entries.get(r.entry_id)!).title : r.memo,
                },
                {
                  key: "qtyMilli",
                  label: "In",
                  numeric: true,
                  render: r => (r.qtyMilli > 0 ? formatQty(r.qtyMilli) : ""),
                },
                {
                  key: "qtyMilli",
                  label: "Out",
                  numeric: true,
                  render: r => (r.qtyMilli < 0 ? formatQty(-r.qtyMilli) : ""),
                },
                {
                  key: "runningQtyMilli",
                  label: "Balance",
                  numeric: true,
                  mobile: "value",
                  render: r => formatQty(r.runningQtyMilli),
                },
                {
                  key: "running_value",
                  label: "Value (Rs)",
                  numeric: true,
                  render: r => formatMoney(r.running_value),
                },
              ]}
            />
            <ReportNote from={period.from} to={period.to} />
          </Card>
        </>
      ) : (
        <>
          <KpiStrip
            cells={[
              { label: "Stock value", paisa: report.value, meta: "At average cost" },
              { label: "Items", value: report.count, meta: "Active items" },
              { label: "Out of stock", value: report.out, meta: "Zero or below" },
            ]}
          />
          <ReportNote />
          <div className="daily-toolbar">
            <SearchInput
              aria-label="Search items"
              placeholder="Search items"
              value={q}
              onChange={e => set({ q: e.target.value || null }, true)}
            />
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={e => set({ archived: e.target.checked ? "1" : null })}
              />
              Show archived
            </label>
          </div>
          <Card title="Stock">
            <Table
              label="Items"
              data={rows}
              onRowClick={r => set({ id: r.id, q: null })}
              columns={[
                {
                  key: "item_id",
                  label: "Item",
                  render: r => (
                    <strong>
                      {r.item.name}
                      {r.item.archived_at ? " · Archived" : ""}
                    </strong>
                  ),
                },
                {
                  key: "qtyMilli",
                  label: "On hand",
                  numeric: true,
                  mobile: "meta",
                  mobileLabel: "On hand:",
                  render: r => `${formatQty(r.qtyMilli)} ${r.item.unit}`,
                },
                { key: "unit_cost", label: "Avg cost (Rs)", numeric: true, render: r => costs(r.unit_cost) },
                {
                  key: "item_id",
                  label: "Sale price (Rs)",
                  numeric: true,
                  render: r => formatMoney(r.item.sale_price),
                },
                { key: "value", label: "Value (Rs)", numeric: true, render: r => formatMoney(r.value) },
              ]}
            />
          </Card>
        </>
      )}
      {(add || edit) && (
        <ItemDrawer
          item={edit ? item : undefined}
          onClose={() => {
            setAdd(false);
            setEdit(false);
          }}
        />
      )}
      {item && params.get("adjust") === "1" && (
        <StockDrawer
          itemId={item.id}
          onOpening={
            canAddOpeningStock(book, item.id) ? () => set({ adjust: null, opening: "1" }, true) : undefined
          }
          onClose={() => set({ adjust: null }, true)}
        />
      )}
      {item && params.get("opening") === "1" && canAddOpeningStock(book, item.id) && (
        <OpeningStockDrawer itemId={item.id} onClose={() => set({ opening: null }, true)} />
      )}
    </div>
  );
}
