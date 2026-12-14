import { useEffect, useState } from 'react';
import { formatPaisa } from '../../lib/money';
import { loadInventoryCashActivity } from '../../services/inventoryService';

export function InventoryCashActivity({ shop, date, revision, onOpen, showEmpty = false }: {
  shop: string; date: string; revision: number; onOpen: () => void; showEmpty?: boolean;
}) {
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof loadInventoryCashActivity>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setActivity(undefined);
    setFailed(false);
    void loadInventoryCashActivity(shop, date)
      .then(data => { if (active) setActivity(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [shop, date, revision]);
  if (!showEmpty && !activity?.length && !failed) return null;
  return <section className="mx-3 mb-4 rounded-lg border border-border-standard bg-surface-bright p-3 sm:mx-5" aria-label="Inventory cash activity">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Inventory payments</h3>
      <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={onOpen}>Open Inventory</button>
    </div>
    {failed ? <p className="text-sm text-secondary" role="status">Inventory payments are unavailable. Connect to view them.</p>
      : !activity?.length ? <p className="text-sm text-secondary">{activity ? 'No inventory payments today.' : 'Loading inventory payments…'}</p> : <ul className="grid gap-2">{activity?.slice(0, 5).map(row => {
        const document = row.inventory_documents;
        if (!document) return <li key={row.id} className="text-sm text-secondary">Payment details unavailable.</li>;
        const sale = document.kind === 'sale';
        const reversed = Boolean(row.reverses_payment_id);
        const label = reversed ? (sale ? 'Receipt reversed for sale' : 'Payment reversed for bill')
          : (sale ? 'Receipt for sale' : 'Payment for bill');
        return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{label} #{document.document_number}
            <small className="ml-2 text-secondary">{row.payment_accounts?.name}</small></span>
          <strong className="num">{formatPaisa(sale !== reversed ? row.amount_paisa : -row.amount_paisa)}</strong>
        </li>;
      })}</ul>}
    {Boolean(activity && activity.length > 5) && <p className="mt-2 text-sm text-secondary">More payments are listed in Inventory.</p>}
  </section>;
}
