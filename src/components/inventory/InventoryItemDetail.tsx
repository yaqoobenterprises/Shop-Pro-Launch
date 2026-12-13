import { useEffect, useState } from "react";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Skeleton } from "../ui/skeleton";
import { loadInventoryItemHistory, type InventoryItem } from "../../services/inventoryService";
import { displayInventoryQuantity } from "../../lib/inventoryAmounts";
import { formatPaisa } from "../../lib/money";
import { formatDisplayDate } from "../../lib/dates";

export function InventoryItemDetail({ shop, item, readHistory = loadInventoryItemHistory, onClose }: { shop: string; item: InventoryItem; readHistory?: typeof loadInventoryItemHistory; onClose: () => void }) {
  const [history, setHistory] = useState<Awaited<ReturnType<typeof loadInventoryItemHistory>>>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(20);

  useEffect(() => {
    if (item.kind !== "stock") return;
    let active = true;
    void readHistory(shop, item.id).then(rows => {
      if (active) setHistory(rows);
    }).catch(() => {
      if (active) setError("Stock movements could not load.");
    });
    return () => { active = false; };
  }, [shop, item.id, item.kind, attempt, readHistory]);

  return <Modal isOpen onClose={onClose} title={item.name} maxWidth="xl" description={item.kind === "stock" ? "Stock item" : "Service"}>
    <div className="inventory-form">
      {item.kind === "stock" && <>
        <div className="inventory-totals"><span>In stock<strong>{displayInventoryQuantity(item.quantity)} {item.unit}</strong></span>
          <span>Stock value<strong>{formatPaisa(item.value_paisa)}</strong></span></div>
        <h3>Stock movements</h3>
        {error && <div role="alert" className="inventory-error">{error} <Button variant="outline" onClick={() => { setError(""); setAttempt(value => value + 1); }}>Retry</Button></div>}
        {!history && !error && <div role="status"><Skeleton className="h-6 w-44" /><span className="sr-only">Loading stock movements</span></div>}
        {history?.length === 0 && <p>No stock movements yet.</p>}
        {Boolean(history?.length) && <ul className="inventory-history">{history?.slice(0, limit).map(row => {
          const document = row.inventory_lines?.inventory_documents;
          const date = row.inventory_document_reversals?.business_date || document?.business_date;
          return <li key={row.id}>
            <span><strong>{row.reverses_movement_id ? "Reversal" : "Stock movement"}{document ? ` · Document #${document.document_number}` : ""}</strong>
              <small>{date ? formatDisplayDate(date) : "Date unavailable"}</small></span>
            <span className="inventory-history__amount"><strong className="num">{displayInventoryQuantity(row.quantity_change)} {item.unit}</strong><small>{formatPaisa(row.value_change_paisa)}</small></span>
          </li>;
        })}</ul>}
        {history && history.length > limit && <Button variant="outline" onClick={() => setLimit(value => value + 20)}>Show older movements</Button>}
      </>}
      {item.kind === "service" && <p>Unit · {item.unit}</p>}
    </div>
  </Modal>;
}
