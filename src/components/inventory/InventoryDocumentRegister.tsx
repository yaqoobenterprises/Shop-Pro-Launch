import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { formatPaisa } from "../../lib/money";
import type { DocumentFilter, InventoryDocument, InventoryParty } from "../../services/inventoryService";
import { Button } from "../common/Button";
import { Skeleton } from "../ui/skeleton";
import { documentLabels } from "./InventoryDocumentForm";

export function InventoryDocumentRegister({ documents, parties, filter, loading, error, retry, onOpen, page, more, onPage }: {
  documents?: InventoryDocument[];
  parties: InventoryParty[];
  filter: DocumentFilter;
  loading: boolean;
  error: string;
  retry: () => void;
  onOpen: (document: InventoryDocument) => void;
  page: number;
  more: boolean;
  onPage: (page: number) => void;
}) {
  const today = getKarachiBusinessDate();
  const outstanding = filter !== "activity";
  return <>
    {loading && <div className="inventory-empty" role="status"><Skeleton className="h-5 w-40" /><span className="sr-only">Loading documents…</span></div>}
    {error && <div className="inventory-empty inventory-error" role="alert"><span>{error}</span> <Button variant="outline" onClick={retry}>Retry loading</Button></div>}
    {!loading && !error && (documents?.length ? <ul className="inventory-list" aria-label="Inventory documents">
      {documents.map(record => {
        const party = parties.find(contact => contact.id === record.party_id);
        const overdue = record.due_paisa > 0 && record.due_date && record.due_date < today;
        return <li key={record.id}>
          <div><strong dir="auto">{outstanding && party ? party.name : `${documentLabels[record.kind]} #${record.document_number}`}</strong>
            <small>{outstanding && party ? `${documentLabels[record.kind]} #${record.document_number} · ` : ""}{formatDisplayDate(record.business_date)}{!outstanding && party ? ` · ${party.name}` : ""}{record.reference ? ` · ${record.reference}` : ""}</small></div>
          <div className="inventory-document-amount">
            {record.kind !== "count" && <strong className="num">{formatPaisa(outstanding ? record.due_paisa : record.kind === 'use' ? record.cogs_paisa : record.total_paisa)}</strong>}
            {record.reversal_id ? <small>Reversed</small> : record.due_paisa > 0 ? <small className={overdue ? "text-danger" : undefined}>
              {overdue ? "Overdue" : "Outstanding"}{!outstanding ? ` · ${formatPaisa(record.due_paisa)}` : ""}
              {record.due_date ? ` · Due ${formatDisplayDate(record.due_date)}` : ""}
            </small> : (record.kind === "sale" || record.kind === "purchase") && <small>Paid</small>}
          </div>
          <Button variant="ghost" onClick={() => onOpen(record)} aria-label={`View ${documentLabels[record.kind].toLowerCase()} ${record.document_number}`}>View</Button>
        </li>;
      })}
    </ul> : <p className="inventory-empty">{outstanding ? "No outstanding documents." : "No posted documents yet."}</p>)}
    {(page > 0 || more) && <nav className="inventory-toolbar inventory-pages" aria-label="Document pagination">
      <Button variant="ghost" disabled={page === 0 || loading} onClick={() => onPage(page - 1)}>Previous</Button><span>Page {page + 1}</span>
      <Button variant="ghost" disabled={!more || loading} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>}
  </>;
}
