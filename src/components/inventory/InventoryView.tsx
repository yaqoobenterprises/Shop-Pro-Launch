import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useEffect, useState } from 'react';
import { PackagePlus, Plus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { formatPaisa } from '../../lib/money';
import { displayInventoryQuantity } from '../../lib/inventoryAmounts';
import { canManageInventory } from '../../lib/permissions';
import { loadInventory, loadInventoryDocuments, type DocumentFilter, type InventoryCatalog, type InventoryDocument,
  type InventoryItem, type InventoryKind, type InventoryParty } from '../../services/inventoryService';
import { Button } from '../common/Button';
import { InventoryItemForm, InventoryPartyForm } from './InventoryCatalogForms';
import { InventoryDocumentForm } from './InventoryDocumentForm';
import { InventoryItemDetail } from "./InventoryItemDetail";
import { InventoryDocumentRegister } from "./InventoryDocumentRegister";
import { InventoryDetail } from './InventoryDetail';
import { loadSampleCatalog, loadSampleDetail, loadSampleDocuments, loadSampleHistory } from "./inventorySample";
import './inventory.css';

type Section = 'stock' | DocumentFilter;
type Dialog = { type: 'item'; item?: InventoryItem } | { type: 'party'; kind: InventoryParty['kind'] }
  | { type: 'item-detail'; item: InventoryItem } | { type: 'document'; kind: InventoryKind } | { type: 'detail'; record: InventoryDocument };

const sections: { id: Section; name: string }[] = [
  { id: 'stock', name: 'Items' }, { id: 'activity', name: 'Activity' },
  { id: 'receivable', name: 'Receivable' }, { id: 'payable', name: 'Payable' },
];

export function InventoryView() {
  const { organization, user, isDemoMode } = useAuth();
  return <InventoryWorkspace key={organization.id} shop={organization.id} sample={isDemoMode}
    canWrite={!isDemoMode && canManageInventory(user?.role)} />;
}

function InventoryWorkspace({ shop, sample, canWrite }: { shop: string; sample: boolean; canWrite: boolean }) {
  const { inventoryEntryKind, setInventoryEntryKind, refreshData, showToast } = useApp();
  const [section, setSection] = useState<Section>('stock');
  const [catalog, setCatalog] = useState<InventoryCatalog>();
  const [docs, setDocs] = useState<Awaited<ReturnType<typeof loadInventoryDocuments>>>();
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [documentError, setDocumentError] = useState('');
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (catalog && canWrite && inventoryEntryKind) {
      if (catalog.items.some(item => inventoryEntryKind !== 'purchase' || item.kind === 'stock')) {
        setDialog({ type: 'document', kind: inventoryEntryKind });
      }
      setInventoryEntryKind(null);
    }
  }, [catalog, canWrite, inventoryEntryKind, setInventoryEntryKind]);

  useEffect(() => {
    let active = true;
    setCatalogError('');
    void (sample ? loadSampleCatalog() : loadInventory(shop)).then(result => { if (active) setCatalog(result); })
      .catch(failure => { if (active) setCatalogError(failure instanceof Error ? failure.message : 'Inventory could not be loaded.'); });
    return () => { active = false; };
  }, [shop, revision, sample]);

  useEffect(() => {
    if (section === 'stock') return;
    let active = true;
    setDocumentError('');
    void (sample ? loadSampleDocuments : loadInventoryDocuments)(shop, section, page).then(result => {
      if (!active) return;
      setDocs(result);
    }).catch(failure => { if (active) setDocumentError(failure instanceof Error ? failure.message : 'Inventory activity could not be loaded.'); });
    return () => { active = false; };
  }, [shop, section, page, revision, sample]);

  const saved = (message: string, next?: Section) => {
    setDialog(null);
    if (next) selectSection(next);
    setRevision(value => value + 1);
    refreshData();
    showToast('success', message);
  };
  const selectSection = (next: Section) => {
    if (next === section && page === 0) return;
    setDocs(undefined);
    setDocumentError('');
    setSection(next);
    setPage(0);
  };
  const updatePage = (next: number) => { setDocs(undefined); setPage(next); };
  const itemRows = catalog?.items.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase())) || [];
  const hasStockItems = catalog?.items.some(item => item.kind === 'stock');

  return <div className="sp-workspace-page inventory-page">
    <WorkspacePageHeader view="inventory" actions={canWrite && <>
        <Button variant="secondary" disabled={!hasStockItems || Boolean(catalogError)} onClick={() => setDialog({ type: 'document', kind: 'purchase' })}>New purchase</Button>
        <Button disabled={!catalog?.items.length || Boolean(catalogError)} onClick={() => setDialog({ type: 'document', kind: 'sale' })}><Plus size={16} />New sale</Button>
    </>} />
    {sample && <p className="inventory-sample-note">Sample records · Sign in to post changes.</p>}
    {catalogError && <div role="alert" className="inventory-error">
      {catalogError} <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Retry loading</Button>
    </div>}
    <nav className="inventory-tabs" aria-label="Inventory sections">{sections.map(({ id, name }) =>
      <button key={id} type="button" aria-current={id === section ? 'page' : undefined} onClick={() => selectSection(id)}>{name}</button>)}</nav>
    {section === 'stock' ? <section className="inventory-panel" aria-label="Inventory items">
      <div className="inventory-toolbar">
        <input aria-label="Search inventory items" type="search" placeholder="Find an itemâ€¦" value={query} onChange={event => setQuery(event.target.value)} />
        {canWrite && catalog && !catalogError && <div className="inventory-actions">
          <Button variant="ghost" disabled={!hasStockItems} onClick={() => setDialog({ type: 'document', kind: 'opening' })}>Opening stock</Button>
          <Button variant="ghost" disabled={!hasStockItems} onClick={() => setDialog({ type: 'document', kind: 'count' })}>Stock count</Button>
          <Button variant="secondary" onClick={() => setDialog({ type: 'item' })}><PackagePlus size={16} />Add item</Button>
        </div>}
      </div>
      {!catalog && !catalogError && <p className="inventory-empty" role="status">Loading itemsâ€¦</p>}
      {catalog && !catalogError && (itemRows.length ? <ul className="inventory-list">
        {itemRows.map(item => <li key={item.id}>
          <div><strong dir="auto">{item.name}</strong><small>{item.kind === 'service' ? 'Service' : 'Stock item'} Â· {item.unit}</small></div>
          <div>{item.kind === 'stock' && <><strong className="num">{displayInventoryQuantity(item.quantity)} {item.unit}</strong><small>Stock value Â· {formatPaisa(item.value_paisa)}</small></>}</div>
          <div className="inventory-row-actions">
            <Button variant="ghost" aria-label={`View ${item.name}`} onClick={() => setDialog({ type: 'item-detail', item })}>View</Button>
            {canWrite && <Button variant="ghost" aria-label={`Edit ${item.name}`} onClick={() => setDialog({ type: 'item', item })}>Edit</Button>}
          </div>
        </li>)}
      </ul> : <div className="inventory-empty"><strong>{query ? 'No matching items' : 'No items yet'}</strong>
        {!query && canWrite && <p>Add an item to begin tracking stock.</p>}</div>)}
    </section> : <section className="inventory-panel" aria-label="Inventory documents">
      <div className="inventory-toolbar">
        <h2>{section === 'receivable' ? 'Customer payments due' : section === 'payable' ? 'Supplier payments due' : 'Posted documents'}</h2>
        {canWrite && catalog && !catalogError && <div className="inventory-actions">
          {section !== 'payable' && <Button variant="secondary" onClick={() => setDialog({ type: 'party', kind: 'customer' })}>Add customer</Button>}
          {section !== 'receivable' && <Button variant="secondary" onClick={() => setDialog({ type: 'party', kind: 'vendor' })}>Add supplier</Button>}
        </div>}
      </div>
      <InventoryDocumentRegister documents={docs?.documents} parties={catalog?.parties || []} filter={section}
        loading={!docs && !documentError} error={documentError} retry={() => setRevision(value => value + 1)}
        onOpen={record => setDialog({ type: 'detail', record })} page={page} more={Boolean(docs?.more)} onPage={updatePage} />
    </section>}
    {dialog?.type === 'item-detail' && <InventoryItemDetail shop={shop} item={dialog.item} readHistory={sample ? loadSampleHistory : undefined} onClose={() => setDialog(null)} />}
    {catalog && dialog?.type === 'item' && <InventoryItemForm shop={shop} catalog={catalog} item={dialog.item} onClose={() => setDialog(null)} onSaved={() => saved('Item saved')} />}
    {catalog && dialog?.type === 'party' && <InventoryPartyForm shop={shop} kind={dialog.kind} onClose={() => setDialog(null)} onSaved={() => saved('Contact saved')} />}
    {catalog && dialog?.type === 'document' && <InventoryDocumentForm shop={shop} catalog={catalog} kind={dialog.kind} onClose={() => setDialog(null)}
      onPosted={() => saved('Inventory document posted', 'activity')} onContactSaved={() => setRevision(value => value + 1)} />}
    {catalog && dialog?.type === 'detail' && <InventoryDetail key={dialog.record.id} shop={shop} catalog={catalog} initialRecord={dialog.record} canWrite={canWrite} readDetail={sample ? loadSampleDetail : undefined}
      onClose={() => setDialog(null)} onChanged={message => { setRevision(value => value + 1); refreshData(); showToast('success', message); }} />}
  </div>;
}
