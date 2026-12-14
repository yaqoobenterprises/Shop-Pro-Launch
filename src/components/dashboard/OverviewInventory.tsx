import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { loadInventory, loadInventoryDocuments, type DocumentFilter } from "../../services/inventoryService";
import { OverviewValue } from "./OverviewPanels";

const sumMoney = (amounts: number[]) => {
  if (amounts.some(amount => !Number.isSafeInteger(amount))) throw new Error("Inventory totals are unavailable.");
  const amount = Number(amounts.reduce((sum, value) => sum + BigInt(value), 0n));
  if (!Number.isSafeInteger(amount)) throw new Error("Inventory total exceeds supported precision.");
  return amount;
};

async function outstanding(shop: string, kind: DocumentFilter) {
  const amounts: number[] = [];
  for (let page = 0; ; page += 1) {
    const result = await loadInventoryDocuments(shop, kind, page);
    amounts.push(...result.documents.map(record => record.reversal_id ? 0 : record.due_paisa));
    if (!result.more) return sumMoney(amounts);
  }
}

export function OverviewInventory({ onOpen }: { onOpen: () => void }) {
  const { isDemoMode, organization } = useAuth();
  if (isDemoMode || !organization?.id) return null;
  return <InventoryPosition key={organization.id} shop={organization.id} onOpen={onOpen} />;
}

function InventoryPosition({ shop, onOpen }: { shop: string; onOpen: () => void }) {
  const { dataVersion } = useApp();
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ version: string; totals?: [number, number, number]; error?: boolean }>();
  const version = `${dataVersion}:${retry}`;
  useEffect(() => {
    let active = true;
    void Promise.all([
      loadInventory(shop).then(({ items }) => sumMoney(items.filter(item => item.kind === "stock").map(item => item.value_paisa))),
      outstanding(shop, "receivable"),
      outstanding(shop, "payable"),
    ]).then(totals => { if (active) setState({ version, totals }); })
      .catch(() => { if (active) setState({ version, error: true }); });
    return () => { active = false; };
  }, [shop, version]);
  const current = state?.version === version ? state : undefined;
  return <section className="overview-panel overview-inventory" aria-labelledby="overview-inventory-title">
    <div className="overview-panel-head"><div><h2 id="overview-inventory-title">Inventory position</h2><p>Current</p></div>
      <button type="button" className="overview-link" onClick={onOpen}>Inventory <ArrowUpRight size={14} aria-hidden="true" /></button></div>
    {current?.error ? <p className="overview-state" role="alert">Inventory totals unavailable. <button type="button" className="overview-link" onClick={() => setRetry(value => value + 1)}>Retry</button></p> :
      <dl className="overview-inventory-grid" aria-busy={!current}>{["Stock value", "Customers owe", "Suppliers due"].map((label, index) =>
        <div key={label}><dt>{label}</dt><dd><OverviewValue amount={current?.totals?.[index]} /></dd></div>)}</dl>}
  </section>;
}
