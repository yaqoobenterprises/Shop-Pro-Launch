import { useRef, useState } from 'react';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { usePartyCommand } from '../../hooks/usePartyCommand';
import { formatPartyAmount } from '../../lib/partyAmounts';
import { Input } from '../common/Input';
import { exportPartyLedger } from './partyLedgerExport';
import { partySample } from './partySample';
import { loadSampleCatalog } from '../inventory/inventorySample';
import { canManageInventory } from '../../lib/permissions';
import { loadInventory, loadInventoryDetail, type InventoryCatalog, type InventoryDocument } from '../../services/inventoryService';
import { InventoryBooksView } from '../inventory/InventoryBooksView';
import { InventoryDetail } from '../inventory/InventoryDetail';
import { InventoryDocumentForm } from '../inventory/InventoryDocumentForm';
import { Button } from '../ui/button';
import { Modal } from '../common/Modal';
import { PartyLedgerHistory } from './PartyLedgerHistory';
import { exportPartyLedgerHistory } from './partyLedgerHistoryService';
import { PartyContactForm } from './PartyContactForm';
import { PartyMoneyForm, PartyAllocationForm } from './PartyMoneyForms';
import { PartyStatementView, PartyTotals, type PartyModal } from './PartyStatementView';
import { usePartyBook } from './usePartyBook';
import { WorkspacePageHeader } from '../layout/WorkspacePageHeader';
import { PartySelect } from './PartySelect';
import type { PartyKind } from '../../types/parties';
import './parties.css';

type BookView = 'customers' | 'suppliers' | 'receivables' | 'payables';

export const CustomersView = () => <PartyBookView view="customers" />;
export const SuppliersView = () => <PartyBookView view="suppliers" />;
export const ReceivablesView = () => <PartyBookView view="receivables" />;
export const PayablesView = () => <PartyBookView view="payables" />;

function PartyBookView({ view }: { view: BookView }) {
  const { organization, user, isDemoMode } = useAuth();
  if (!isDemoMode && !canManageInventory(user?.role)) return <InventoryBooksView view={view} />;
  return <PartyBook key={organization.id + ':' + user?.id + ':' + view} org={organization.id} view={view} sample={isDemoMode} />;
}

function PartyBook({ org, view, sample }: { org: string; view: BookView; sample: boolean }) {
  const customer = view === 'customers' || view === 'receivables';
  const kind: PartyKind = customer ? 'CUSTOMER' : 'SUPPLIER';
  const outstanding = view === 'receivables' || view === 'payables';
  const { refreshData, showToast } = useApp();
  const [selected, setSelected] = useState<string | null>(null), [version, setVersion] = useState(0);
  const [modal, setModal] = useState<PartyModal | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [stock, setStock] = useState<{ catalog: InventoryCatalog; document?: InventoryDocument }>();
  const [stockLoading, setStockLoading] = useState(false);
  const openStock = async (id?: string) => {
    setStockLoading(true);
    try {
      const [catalog, detail] = await Promise.all([sample ? loadSampleCatalog() : loadInventory(org),
        id ? (sample ? partySample.detail : loadInventoryDetail)(org, id) : undefined]);
      setStock({ catalog, document: detail?.document });
    } catch {
      showToast('error', 'Inventory could not load. Reconnect and try again.');
    } finally {
      setStockLoading(false);
    }
  };
  const command = usePartyCommand(org, contact => {
    setModal(null); showToast('success', 'Changes saved'); setVersion(value => value + 1); refreshData();
    if (contact.kind === kind) setSelected(contact.id);
  });
  const book = usePartyBook(org, kind, selected, version, outstanding, sample), locked = command.busy || Boolean(command.pending);
  const statement = book.statement?.contact.id === selected ? book.statement : null;
  const hasHistory = !sample && import.meta.env.VITE_ENABLE_GENERAL_LEDGER === 'true';
  async function exportStatement() {
    if (!statement || exporting) return;
    setExporting(true);
    try {
      if (hasHistory) await exportPartyLedgerHistory(org, statement.contact.id, customer);
      else await exportPartyLedger(org, statement, sample);
    }
    catch { showToast('error', 'The statement could not be exported. Try again.'); }
    finally { setExporting(false); }
  }
  function open(value: PartyModal) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    command.clearError(); setModal(value);
  }
  const feedback = <>
    {command.error && <p role="alert" className="text-sm text-destructive">{command.error}</p>}
    {command.pending && !command.busy && <div className="party-pending" role="status"><p>A previous save needs confirmation.</p>
      <Button variant="outline" onClick={() => void command.retry()}>Retry confirmation</Button></div>}
    {command.busy && <p role="status">Saving…</p>}
  </>;
  const title = modal?.action === 'CREATE' ? `Add ${customer ? 'customer' : 'supplier'}` : modal?.action === 'EDIT' ? 'Edit details'
    : modal?.action === 'DOCUMENT' ? customer ? 'Add credit sale' : 'Add supplier bill' : modal?.action === 'PAYMENT' ? customer ? 'Record customer receipt' : 'Record supplier payment'
      : modal?.action === 'ALLOCATE' ? 'Apply advance' : modal?.action === 'UNALLOCATE' ? 'Unapply payments' : modal?.action === 'ARCHIVE' ? 'Archive contact'
        : modal?.action === 'RESTORE' ? 'Restore contact' : modal?.action === 'VOID_DOCUMENT' ? 'Cancel document' : 'Cancel payment';
  const more = { moreDocuments: statement?.documentsMore || false, moreBusy: book.detailMoreBusy,
    onMore: () => void book.loadStatementMore('documents') };
  return <section className="sp-workspace-page party-book">
    {!sample && !modal && feedback}
    {selected ? <>
      {(!statement && !book.detailError) && <header className="sp-page-header"><div className="sp-page-heading"><h1>Statement</h1><p className="sp-page-context" role="status">Loading statement…</p></div>
        <Button variant="outline" onClick={() => setSelected(null)}>Back to {view}</Button></header>}
      {book.detailError && <div role="alert" className="party-load-error"><p>{book.detailError}</p><Button variant="outline" onClick={book.reload}>Retry statement</Button><Button variant="ghost" onClick={() => setSelected(null)}>Back to {view}</Button></div>}
      {statement && <PartyStatementView key={statement.contact.id} statement={statement} readOnly={sample}
        history={hasHistory ? <PartyLedgerHistory shop={org} partyId={statement.contact.id} customer={customer}
          refreshVersion={version} showExport={false} onStockDocument={id => void openStock(id)} /> : undefined} exporting={exporting} onExport={() => void exportStatement()} locked={locked || stockLoading} backLabel={view} onStockDocument={id => void openStock(id)} onAddStock={() => void openStock()} moreBusy={book.detailMoreBusy} onBack={() => setSelected(null)} onOpen={open} onMore={section => void book.loadStatementMore(section)} />}
    </> : <>
      <WorkspacePageHeader view={view} actions={!outstanding && !sample &&
        <Button disabled={locked || book.loading} onClick={() => open({ action: 'CREATE' })}><Plus size={16} />Add {customer ? 'customer' : 'supplier'}</Button>
      } />
      {sample && <p className="inventory-sample-note">Sample records</p>}
      {book.state === 'active' && <PartyTotals amounts={book.page?.summary || null} customer={customer} />}
      <section className="panel party-section">
        <div className="party-filters">
          <label className="sp-register-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label={customer ? 'Search customers' : 'Search suppliers'} placeholder="Search name or phone" maxLength={100} value={book.search} onChange={event => book.setSearch(event.target.value)} /></label>
          <PartySelect label="Balance" inline value={book.scope} onChange={book.setScope}>{!outstanding && <option value="all">All balances</option>}<option value="unpaid">{customer ? 'To collect' : 'To pay'}</option><option value="overdue">Overdue</option></PartySelect>
          {!outstanding && <PartySelect label="Contact status" inline value={book.state} onChange={book.setState}><option value="active">Active</option><option value="archived">Archived</option></PartySelect>}
        </div>
        {book.loading && <p role="status" className="party-empty">Loading {customer ? 'customers' : 'suppliers'}…</p>}
        {book.error && <div role="alert" className="party-load-error"><p>{book.error}</p><Button variant="outline" onClick={book.reload}>Retry records</Button></div>}
        {book.page && <><ul className="party-contacts">{book.page.rows.map(contact => <li key={contact.id}><button type="button" className="party-contact" onClick={() => setSelected(contact.id)} aria-label={`Open statement for ${contact.name}`}>
          <span className="party-contact-identity">
            <strong dir="auto">{contact.name}</strong>
            {outstanding && book.scope !== 'overdue' && BigInt(contact.overdueMinor) > 0n
              ? <small className="party-overdue">{formatPartyAmount(contact.overdueMinor)} overdue</small>
              : (contact.accountNumber || contact.phone) && <small dir="ltr">{[contact.accountNumber, contact.phone].filter(Boolean).join(' · ')}</small>}
          </span>
          <span className="party-contact-balance">
            <strong className="num">{formatPartyAmount(book.scope === 'overdue' ? contact.overdueMinor : contact.dueMinor)}</strong>
            {BigInt(contact.advanceMinor) > 0n && <small>{formatPartyAmount(contact.advanceMinor)} advance</small>}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button></li>)}</ul>
          {!book.page.rows.length && <p className="party-empty" role="status">{book.search ? 'No matching contacts.' : outstanding ? 'No outstanding balances.' : 'No ' + (customer ? 'customers' : 'suppliers') + ' found.'}</p>}
          {book.page.hasMore && <Button variant="outline" disabled={book.moreBusy} onClick={() => void book.loadMore()}>Load more {customer ? 'customers' : 'suppliers'}</Button>}
        </>}
      </section>
    </>}
    {stock && selected && (stock.document ? <InventoryDetail shop={org} initialRecord={stock.document} catalog={stock.catalog} canWrite={!sample} readDetail={sample ? partySample.detail : undefined}
      onClose={() => setStock(undefined)} onChanged={message => { setVersion(value => value + 1); book.reload(); refreshData(); showToast('success', message); }} />
      : <InventoryDocumentForm shop={org} kind={customer ? 'sale' : 'purchase'} fixedPartyId={selected}
          catalog={stock.catalog} onClose={() => setStock(undefined)} onContactSaved={book.reload}
          onPosted={() => { setStock(undefined); setVersion(value => value + 1); book.reload(); refreshData(); showToast('success', 'Document posted'); }} />)}
    <Modal isOpen={Boolean(modal)} isBusy={command.busy} onClose={() => setModal(null)} title={title} maxWidth="xl" returnFocusRef={trigger}>
      {modal && <div className="party-form">
        {modal.action === 'CREATE' || modal.action === 'EDIT' ? <PartyContactForm key={modal.contact?.id || 'new'} kind={kind} contact={modal.contact} locked={locked} onSubmit={(action, data) => void command.run(action, data)} />
          : (modal.action === 'DOCUMENT' || modal.action === 'PAYMENT') && modal.contact ? <PartyMoneyForm key={`${modal.action}:${modal.document?.id || 'new'}`} org={org} contact={modal.contact} documentMode={modal.action === 'DOCUMENT'} documents={statement?.documents || []} target={modal.document} locked={locked} onSubmit={(action, data) => void command.run(action, data)} {...more} />
            : modal.action === 'ALLOCATE' && modal.contact && modal.payment ? <PartyAllocationForm contact={modal.contact} payment={modal.payment} documents={statement?.documents || []} locked={locked} onSubmit={(action, data) => void command.run(action, data)} {...more} />
              : <PartyConfirmation modal={modal} locked={locked} onSubmit={data => void command.run(modal.action, data)} />}
        {feedback}
      </div>}
    </Modal>
  </section>;
}
function PartyConfirmation({ modal, locked, onSubmit }: { modal: PartyModal; locked: boolean; onSubmit: (data: Record<string, unknown>) => void }) {
  const [reason, setReason] = useState('');
  const cancellation = ['VOID_DOCUMENT', 'VOID_PAYMENT', 'UNALLOCATE'].includes(modal.action);
  return <form className="party-form" onSubmit={event => {
    event.preventDefault(); onSubmit({ partyId: modal.contact?.id, id: modal.document?.id || modal.payment?.id || modal.contact?.id, version: modal.contact?.version, reason });
  }}><p className="party-hint">{modal.action === 'ARCHIVE' ? 'Clear all outstanding balances and advances before archiving.' : modal.action === 'RESTORE' ? 'Restore this contact to the active directory.'
    : modal.action === 'UNALLOCATE' ? 'Applied payments will return to available advances.'
      : modal.action === 'VOID_PAYMENT' && !modal.payment?.opening ? 'The account movement will reverse today and affected balances will reopen.'
        : 'This record will be cancelled and kept in history.'}</p>
    {cancellation && <Input label="Reason" required minLength={3} maxLength={500} disabled={locked} value={reason} onChange={event => setReason(event.target.value)} />}
    <Button type="submit" disabled={locked}>{cancellation ? modal.action === 'UNALLOCATE' ? 'Unapply payments' : 'Confirm cancellation' : 'Confirm'}</Button>
  </form>;
}
