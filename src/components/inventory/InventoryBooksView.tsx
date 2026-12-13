import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Search } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { canManageInventory } from "../../lib/permissions";
import { loadInventory, loadInventoryDocuments, loadInventoryOutstanding, type DocumentFilter, type InventoryCatalog, type InventoryDocument, type InventoryParty } from "../../services/inventoryService";
import { AnimatedAmount } from "../common/AnimatedAmount";
import { Button } from "../common/Button";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { InventoryPartyForm } from "./InventoryCatalogForms";
import { InventoryDetail } from "./InventoryDetail";
import { InventoryDocumentRegister } from "./InventoryDocumentRegister";
import { loadSampleCatalog, loadSampleDetail, loadSampleDocuments, loadSampleOutstanding } from "./inventorySample";
import "./inventory.css";

type View = "customers" | "suppliers" | "receivables" | "payables";

export const CustomersView = () => <InventoryBooksView view="customers" />;
export const SuppliersView = () => <InventoryBooksView view="suppliers" />;
export const ReceivablesView = () => <InventoryBooksView view="receivables" />;
export const PayablesView = () => <InventoryBooksView view="payables" />;

function InventoryBooksView({ view }: { view: View }) {
  const { user, organization, isDemoMode } = useAuth();
  return <InventoryBooks key={organization.id} shop={organization.id} view={view} sample={isDemoMode}
    canWrite={!isDemoMode && canManageInventory(user?.role)} />;
}

function InventoryBooks({ shop, view, sample, canWrite }: { shop: string; view: View; sample: boolean; canWrite: boolean }) {
  const { showToast } = useApp();
  const directory = view === "customers" || view === "suppliers";
  const customer = view === "customers" || view === "receivables";
  const kind = customer ? "customer" : "vendor";
  const partyLabel = customer ? "customer" : "supplier";
  const filter: DocumentFilter = directory ? "activity" : customer ? "receivable" : "payable";
  const [catalog, setCatalog] = useState<InventoryCatalog>();
  const [catalogError, setCatalogError] = useState("");
  const [revision, setRevision] = useState(0);
  const [party, setParty] = useState<InventoryParty | null>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let active = true;
    void (sample ? loadSampleCatalog() : loadInventory(shop)).then(data => {
      if (active) setCatalog(data);
    }).catch(() => {
      if (active) setCatalogError("Contacts could not load.");
    });
    return () => { active = false; };
  }, [sample, shop, revision]);

  const reload = () => {
    setCatalogError("");
    setRevision(value => value + 1);
  };
  const rows = catalog?.parties.filter(contact => contact.kind === kind && contact.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="sp-workspace-page inventory-page inventory-books">
    {party ? <header className="sp-page-header">
      <div className="sp-page-heading">
        <button type="button" className="inventory-back" onClick={() => setParty(null)}><ArrowLeft size={15} />Back to {view}</button>
        <h1 dir="auto">{party.name}</h1>
        <p className="sp-page-context">Inventory statement</p>
      </div>
    </header> : <WorkspacePageHeader view={view} description={directory ? undefined : "Outstanding inventory documents"}
      actions={directory && canWrite && <Button onClick={() => setAdding(true)}><Plus size={16} />Add {partyLabel}</Button>} />}
    {sample && <p className="inventory-sample-note">Sample records · Sign in to post changes.</p>}
    {catalogError && <div className="inventory-error" role="alert">{catalogError} <Button variant="outline" onClick={reload}>Retry loading</Button></div>}
    {!catalog && !catalogError && <p className="panel inventory-empty" role="status">Loading {directory ? "contacts" : "documents"}…</p>}
    {catalog && (party || !directory) && <BookDocuments key={party?.id ?? view} shop={shop} catalog={catalog} sample={sample} canWrite={canWrite} customer={customer} filter={filter} partyId={party?.id} />}
    {catalog && directory && !party && <section className="inventory-panel" aria-label={customer ? "Customer directory" : "Supplier directory"}>
      <div className="inventory-toolbar">
        <label className="sp-register-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label={`Search ${view}`} placeholder={`Search ${view}`} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <span className="inventory-record-count">{rows?.length} {rows?.length === 1 ? "contact" : "contacts"}</span>
      </div>
      {rows?.length ? <ul className="inventory-directory">{rows.map(contact => <li key={contact.id}><button type="button" onClick={() => setParty(contact)}>
        <strong dir="auto">{contact.name}</strong><span>View statement <ChevronRight size={15} aria-hidden="true" /></span>
      </button></li>)}</ul> : <p className="inventory-empty" role="status">{search ? "No matching contacts." : `No ${view} yet.`}</p>}
    </section>}
    {adding && <InventoryPartyForm shop={shop} kind={kind} onClose={() => setAdding(false)}
      onSaved={() => { setAdding(false); reload(); showToast("success", "Contact saved"); }} />}
  </div>;
}

function BookDocuments({ shop, catalog, sample, canWrite, customer, filter, partyId }: {
  shop: string; catalog: InventoryCatalog; sample: boolean; canWrite: boolean; customer: boolean; filter: DocumentFilter; partyId?: string;
}) {
  const { refreshData, showToast } = useApp();
  const [balance, setBalance] = useState<{ amount: number; count: number } | null>();
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadInventoryDocuments>>>();
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [document, setDocument] = useState<InventoryDocument | null>(null);
  useEffect(() => {
    let active = true;
    void (sample ? loadSampleDocuments : loadInventoryDocuments)(shop, filter, page, partyId).then(data => {
      if (active) setResult(data);
    }).catch(() => {
      if (active) setError("Documents could not load.");
    });
    return () => { active = false; };
  }, [shop, sample, filter, page, partyId, revision]);

  useEffect(() => {
    let active = true;
    void (sample ? loadSampleOutstanding : loadInventoryOutstanding)(shop, partyId).then(data => {
      if (active) setBalance(customer ? data.receivables : data.payables);
    }).catch(() => { if (active) setBalance(null); });
    return () => { active = false; };
  }, [shop, sample, partyId, customer, revision]);

  const refresh = () => { setResult(undefined); setBalance(undefined); setError(""); setRevision(value => value + 1); };
  return <>
  <section className="panel inventory-book-summary" aria-label="Current outstanding balance">
    <div><span>{customer ? "To collect" : "To pay"}</span>
      <strong className="num"><AnimatedAmount amountPaisa={balance?.amount ?? 0} loading={balance === undefined} error={balance === null} /></strong>
    </div>
    {balance && <span className="inventory-record-count">{balance.count} open {balance.count === 1 ? "document" : "documents"}</span>}
    {balance === null && <Button variant="outline" onClick={refresh}>Retry balances</Button>}
  </section>
  <section className="inventory-panel" aria-label={partyId ? "Statement documents" : "Open documents"}>
    {partyId && <div className="inventory-toolbar"><h2>Posted documents</h2></div>}
    <InventoryDocumentRegister documents={result?.documents} parties={partyId ? [] : catalog.parties} filter={filter}
      loading={!result && !error} error={error} retry={refresh} page={page} more={Boolean(result?.more)} onOpen={setDocument}
      onPage={next => { setResult(undefined); setError(""); setPage(next); }} />
    {document && <InventoryDetail shop={shop} initialRecord={document} catalog={catalog} canWrite={canWrite}
      readDetail={sample ? loadSampleDetail : undefined} onClose={() => setDocument(null)} onChanged={message => { refresh(); refreshData(); showToast("success", message); }} />}
  </section></>;
}
