import { InventoryDemo } from "./InventoryDemo";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, PackagePlus, Plus } from 'lucide-react';
import { useApp, type InventoryEntryRequest } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { formatDisplayDate, getKarachiBusinessDate } from '../../lib/dates';
import { formatPaisa } from '../../lib/money';
import { displayInventoryQuantity } from '../../lib/inventoryAmounts';
import { canManageInventory } from '../../lib/permissions';
import { loadInventory, loadInventoryDocuments, type DocumentFilter, type InventoryCatalog, type InventoryDocument,
  type InventoryItem, type InventoryKind, type InventoryParty } from '../../services/inventoryService';
import { Button } from '../common/Button';
import { InventoryItemForm, InventoryPartyForm } from './InventoryCatalogForms';
import { documentLabels, InventoryDocumentForm } from './InventoryDocumentForm';
import { TicketBookingForm } from './TicketBookingForm';
import { InventoryDetail } from './InventoryDetail';
import './inventory.css';

type Section = 'stock' | DocumentFilter;
type Dialog = { type: 'item'; item?: InventoryItem } | { type: 'party'; kind: InventoryParty['kind'] }
  | { type: 'document'; kind: InventoryKind } | { type: 'detail'; record: InventoryDocument };

const sections: { id: Section; name: string }[] = [
  { id: 'stock', name: 'Items' },
  { id: 'receivable', name: 'Receivable' }, { id: 'payable', name: 'Payable' },
];

export function InventoryView() {
  const { organization, user, isDemoMode } = useAuth();
  if (isDemoMode) return <InventoryDemo />;
  return <InventoryWorkspace key={organization.id} shop={organization.id} canWrite={canManageInventory(user?.role)} />;
}

function InventoryWorkspace({ shop, canWrite }: { shop: string; canWrite: boolean }) {
  const { inventoryEntryRequest, setInventoryEntryRequest, setCurrentView, refreshData, showToast } = useApp();
  const [entry, setEntry] = useState<{ kind: 'sale' | 'purchase'; fromCashBook?: InventoryEntryRequest } | null>(
    () => canWrite && inventoryEntryRequest ? { kind: inventoryEntryRequest.kind, fromCashBook: inventoryEntryRequest } : canWrite&&/^#\/stock\/(sale|purchase)$/.test(window.location.hash)?{kind:window.location.hash.endsWith('/sale')?'sale':'purchase'}:null,
  );
  const entryHeading = useRef<HTMLHeadingElement>(null);
  const [ticketOpen,setTicketOpen]=useState(false);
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
    if (inventoryEntryRequest) setInventoryEntryRequest(null);
  }, [inventoryEntryRequest, setInventoryEntryRequest]);

  useEffect(() => {
    if (entry && canWrite) entryHeading.current?.focus();
  }, [entry, canWrite]);

  useEffect(() => {
    let active = true;
    setCatalogError('');
    void loadInventory(shop).then(result => { if (active) setCatalog(result); })
      .catch(failure => { if (active) setCatalogError(failure instanceof Error ? failure.message : 'Inventory could not be loaded.'); });
    return () => { active = false; };
  }, [shop, revision]);

  useEffect(() => {
    if (section === 'stock') return;
    let active = true;
    setDocumentError('');
    void loadInventoryDocuments(shop, section, page).then(result => {
      if (!active) return;
      setDocs(result);
    }).catch(failure => { if (active) setDocumentError(failure instanceof Error ? failure.message : 'Inventory activity could not be loaded.'); });
    return () => { active = false; };
  }, [shop, section, page, revision]);

  const saved = (message: string, next?: Section) => {
    setDialog(null);
    if(window.location.hash.startsWith("#/stock"))window.location.hash="/stock";
    if (next) selectSection(next);
    setRevision(value => value + 1);
    refreshData();
    showToast('success', message);
  };
  const selectSection = (next: Section) => {
    if(next==='activity'){setCurrentView('sales');return;}
    if (next === section && page === 0) return;
    setDocs(undefined);
    setDocumentError('');
    setSection(next);
    setPage(0);
  };
  const updatePage = (next: number) => { setDocs(undefined); setPage(next); };
  const itemRows = catalog?.items.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase())) || [];
  const hasStockItems = catalog?.items.some(item => item.kind === 'stock');
  const today = getKarachiBusinessDate();
  const closeEntry = () => {
    if (entry?.fromCashBook) setCurrentView('chat');else window.location.hash='/stock';
    setEntry(null);
  };
  const entryTitle = entry?.kind === 'sale' ? 'New sale' : 'New purchase';

  if (entry && canWrite) {
    const hasEligibleItems = catalog?.items.some(item => entry.kind === 'sale' || item.kind === 'stock');
    return <div className="sp-workspace-page inventory-page">
      <WorkspacePageHeader view="inventory" actions={<Button variant="ghost" onClick={closeEntry}>
        <ArrowLeft size={16} aria-hidden="true" />{entry.fromCashBook ? 'Cash Book' : 'Inventory items'}
      </Button>} />
      <section className="inventory-panel inventory-entry" aria-labelledby="inventory-entry-heading">
        <h2 id="inventory-entry-heading" ref={entryHeading} tabIndex={-1}>{entryTitle}</h2>
        {entry.kind==='sale' && catalog && <Button variant="ghost" onClick={()=>setTicketOpen(true)}>Ticket booking</Button>}
        {ticketOpen && catalog && <TicketBookingForm shop={shop} catalog={catalog} onClose={()=>setTicketOpen(false)} onPosted={()=>{setTicketOpen(false);setEntry(null);saved(navigator.onLine?'Booking saved':'Saved on device · Pending sync');}}/>}
        {catalogError ? <div role="alert" className="inventory-error">
          {catalogError} <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Retry loading</Button>
        </div> : !catalog ? <p role="status">Loading items…</p> : hasEligibleItems ?
          <InventoryDocumentForm key={entry.kind} shop={shop} catalog={catalog} kind={entry.kind} inline defaults={entry.fromCashBook}
            onClose={closeEntry} onCatalogChanged={() => setRevision(value => value + 1)}
            onPosted={() => {
              setEntry(null);
              setCatalog(undefined);
              setQuery('');
              saved(navigator.onLine ? (entry.kind === 'purchase' ? 'Purchase saved' : 'Sale saved') : 'Saved on device · Pending sync', 'stock');
            }} /> :
          <div className="inventory-form">
            <p className="inventory-hint">{entry.kind === 'purchase' ? 'Add the stock item you bought.' : 'Add the item or service you sold.'}</p>
            <InventoryItemForm shop={shop} catalog={catalog} inline stockOnly={entry.kind === 'purchase'} onClose={closeEntry}
              onSaved={() => { setCatalog(undefined); setRevision(value => value + 1); showToast('success', 'Item added'); }} />
          </div>}
      </section>
    </div>;
  }

  return <div className="sp-workspace-page inventory-page">
    <WorkspacePageHeader view="inventory" actions={canWrite && <>
        <Button variant="secondary" disabled={!catalog || Boolean(catalogError)}
          onClick={() => {window.location.hash='/stock/purchase';setEntry({kind:'purchase'});}}><ArrowDownToLine size={16} aria-hidden="true" />New purchase</Button>
        <Button disabled={!catalog || Boolean(catalogError)} onClick={() => {window.location.hash='/stock/sale';setEntry({kind:'sale'});}}><Plus size={16} aria-hidden="true" />New sale</Button>
    </>} />
    {(catalogError || documentError) && <div role="alert" className="inventory-error">
      {catalogError || documentError} <Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Retry loading</Button>
    </div>}
    {catalog?.cached && <p role="status">Cached stock · Pending entries not included</p>}
    <nav className="inventory-tabs" aria-label="Inventory sections">{sections.map(({ id, name }) =>
      <button key={id} type="button" aria-current={id === section ? 'page' : undefined} onClick={() => selectSection(id)}>{name}</button>)}</nav>
    {section === 'stock' ? <section className="inventory-panel" aria-label="Inventory items">
      <div className="inventory-toolbar">
        <input aria-label="Search inventory items" type="search" placeholder="Find an item…" value={query} onChange={event => setQuery(event.target.value)} />
        {canWrite && catalog && !catalogError && <div className="inventory-actions">
          <Button variant="ghost" disabled={!hasStockItems} onClick={() => setDialog({ type: 'document', kind: 'opening' })}>Opening stock</Button>
          <Button variant="ghost" disabled={!hasStockItems} onClick={() => setDialog({ type: 'document', kind: 'count' })}>Stock count</Button>
          <Button variant="ghost" disabled={!hasStockItems} onClick={() => setDialog({type:"document",kind:"use"})}>Use / wastage</Button>
          <Button variant="secondary" onClick={() => setDialog({ type: 'item' })}><PackagePlus size={16} />Add item</Button>
        </div>}
      </div>
      {!catalog && !catalogError && <p className="inventory-empty" role="status">Loading items…</p>}
      {catalog && !catalogError && (itemRows.length ? <ul className="inventory-list">
        {itemRows.map(item => {
          const materialCount = catalog.components.filter(component => component.service_id === item.id).length;
          return <li key={item.id}>
            <div><strong>{item.name}</strong><small>{item.kind === 'service' ? 'Service' : 'Stock item'} · {item.unit}</small></div>
            <div>{item.kind === 'stock' ? <><strong>{displayInventoryQuantity(item.quantity)} {item.unit}</strong><small>Avg cost · {formatPaisa(Number(item.quantity)>0?Math.round(item.value_paisa/Number(item.quantity)):0)}</small><small>Sell · {formatPaisa(item.selling_price_paisa||0)}</small><small>Last buy · {item.last_purchase_paisa==null?"—":formatPaisa(item.last_purchase_paisa)}</small>{Number(item.quantity)<=Number(item.minimum_quantity||0)&&<small className="text-danger">Low stock</small>}</>
              : <small>{materialCount ? `${materialCount} preset ${materialCount === 1 ? 'material' : 'materials'}` : 'No material preset'}</small>}</div>
            {canWrite && <Button variant="ghost" aria-label={`Edit ${item.name}`} onClick={() => setDialog({ type: 'item', item })}>Edit</Button>}
          </li>;
        })}
      </ul> : <div className="inventory-empty"><strong>{query ? 'No matching items' : 'No items yet'}</strong>
        {!query && canWrite && <p>Use New purchase for goods you bought or Opening stock for goods you already have.</p>}</div>)}
    </section> : <section className="inventory-panel" aria-label="Inventory documents">
      <div className="inventory-toolbar">
        <h2>{section === 'receivable' ? 'Customer payments due' : section === 'payable' ? 'Vendor payments due' : 'Posted documents'}</h2>
        {canWrite && catalog && !catalogError && <div className="inventory-actions">
          {section !== 'payable' && <Button variant="secondary" onClick={() => setDialog({ type: 'party', kind: 'customer' })}>Add customer</Button>}
          {section !== 'receivable' && <Button variant="secondary" onClick={() => setDialog({ type: 'party', kind: 'vendor' })}>Add vendor</Button>}
        </div>}
      </div>
      {!docs && !documentError && <p role="status" className="inventory-empty">Loading documents…</p>}
      {docs && !documentError && (docs.documents.length ? <ul className="inventory-list">
        {docs.documents.map(record => {
          const contact = catalog?.parties.find(party => party.id === record.party_id);
          const overdue = record.due_paisa > 0 && record.due_date && record.due_date < today;
          return <li key={record.id}>
            <div><strong>{documentLabels[record.kind]} #{record.document_number}</strong><small>
              {formatDisplayDate(record.business_date)}{contact ? ` · ${contact.name}` : ''}
              {record.reference ? ` · ${record.reference}` : ''}</small></div>
            <div><strong>{record.kind === 'count' ? '' : formatPaisa(section === 'activity' ? record.total_paisa : record.due_paisa)}</strong>
              {record.reversal_id && <small>Reversed</small>}
              {record.due_paisa > 0 && <small className={overdue ? 'text-danger' : undefined}>
                {overdue ? 'Overdue' : 'Outstanding'}{section === 'activity' ? ` · ${formatPaisa(record.due_paisa)}` : ''}
                {record.due_date ? ` · Due ${formatDisplayDate(record.due_date)}` : ''}
              </small>}</div>
            <Button variant="ghost" disabled={!catalog} onClick={() => setDialog({ type: 'detail', record })}
              aria-label={`View ${documentLabels[record.kind].toLowerCase()} ${record.document_number}`}>View</Button>
          </li>;
        })}
      </ul> : <div className="inventory-empty">{section === 'activity' ? 'No posted inventory documents yet.' : 'No outstanding documents.'}</div>)}
      {(page > 0 || docs?.more) && <div className="inventory-toolbar inventory-pages">
        <Button variant="ghost" disabled={page === 0} onClick={() => updatePage(page - 1)}>Previous</Button><span>Page {page + 1}</span>
        <Button variant="ghost" disabled={!docs?.more} onClick={() => updatePage(page + 1)}>Next</Button>
      </div>}
    </section>}
    {catalog && dialog?.type === 'item' && <InventoryItemForm shop={shop} catalog={catalog} item={dialog.item} onClose={() => setDialog(null)} onSaved={() => saved('Item saved')} />}
    {catalog && dialog?.type === 'party' && <InventoryPartyForm shop={shop} kind={dialog.kind} onClose={() => setDialog(null)} onSaved={() => saved('Contact saved')} />}
    {catalog && dialog?.type === 'document' && <InventoryDocumentForm shop={shop} catalog={catalog} kind={dialog.kind} onClose={() => setDialog(null)}
      onPosted={() => saved(navigator.onLine?'Stock entry saved':'Saved on device · Pending sync', 'stock')} onCatalogChanged={() => setRevision(value => value + 1)} />}
    {catalog && dialog?.type === 'detail' && <InventoryDetail key={dialog.record.id} shop={shop} catalog={catalog} initialRecord={dialog.record} canWrite={canWrite}
      onClose={() => setDialog(null)} onChanged={message => { setRevision(value => value + 1); refreshData(); showToast('success', message); }} />}
  </div>;
}
