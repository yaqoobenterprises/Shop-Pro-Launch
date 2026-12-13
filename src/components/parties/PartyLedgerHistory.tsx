import { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, Download } from 'lucide-react';
import { formatDisplayDate } from '../../lib/dates';
import { formatPartyAmount } from '../../lib/partyAmounts';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { exportPartyLedgerHistory, loadPartyLedgerHistory, partyLedgerCursor, type PartyLedgerEntry, type PartyLedgerPage } from './partyLedgerHistoryService';
import './partyLedgerHistory.css';

interface PartyLedgerHistoryProps {
  shop: string;
  partyId: string;
  customer: boolean;
  refreshVersion?: number;
  onStockDocument?: (id: string) => void;
  showExport?: boolean;
}

interface LoadedLedger {
  key: string;
  page?: PartyLedgerPage;
  error?: string;
}

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Transaction history could not load. Try again.';

function movement(value: string) {
  const minor = BigInt(value);
  if (minor === 0n) return '—';
  return (minor > 0n ? '+' : '') + formatPartyAmount(value);
}

export function PartyLedgerHistory({ shop, partyId, customer, refreshVersion = 0, onStockDocument, showExport = true }: PartyLedgerHistoryProps) {
  const headingId = useId();
  const [attempt, retry] = useState(0);
  const key = [shop, partyId, refreshVersion, attempt].join(':');
  const [loaded, setLoaded] = useState<LoadedLedger>();
  const [pagingKey, setPagingKey] = useState('');
  const [exportKey, setExportKey] = useState('');
  const [actionError, setActionError] = useState<{ key: string; message: string }>();
  const [detail, setDetail] = useState<{ key: string; row: PartyLedgerEntry }>();
  const trigger = useRef<HTMLElement | null>(null);
  const paging = useRef<string | null>(null);
  const exporting = useRef<string | null>(null);
  const current = loaded?.key === key ? loaded : undefined;
  const page = current?.page;
  const selected = detail?.key === key ? detail.row : undefined;
  const paymentLabel = customer ? 'Received' : 'Paid';

  useEffect(() => {
    let currentRequest = true;
    void loadPartyLedgerHistory(shop, partyId).then(next => {
      if (currentRequest) setLoaded({ key, page: next });
    }).catch(error => {
      if (currentRequest) setLoaded({ key, error: errorMessage(error) });
    });
    return () => { currentRequest = false; };
  }, [key, partyId, shop]);

  async function loadMore() {
    const tail = page?.rows.at(-1);
    if (!page?.hasMore || !tail || paging.current === key) return;
    paging.current = key;
    setPagingKey(key);
    setActionError(undefined);
    try {
      const next = await loadPartyLedgerHistory(shop, partyId, partyLedgerCursor(tail));
      const ids = new Set(page.rows.map(row => row.id));
      if (next.accountNumber !== page.accountNumber || next.controlNumber !== page.controlNumber ||
        next.rows.some(row => ids.has(row.id))) {
        throw new Error('The ledger changed. Reload the history before continuing.');
      }
      setLoaded(previous => previous?.key === key && previous.page === page
        ? { key, page: { ...next, rows: [...page.rows, ...next.rows] } } : previous);
    } catch (error) {
      if (paging.current === key) setActionError({ key, message: errorMessage(error) });
    } finally {
      if (paging.current === key) {
        paging.current = null;
        setPagingKey('');
      }
    }
  }

  async function download() {
    if (exporting.current || !page?.rows.length) return;
    exporting.current = key;
    setExportKey(key);
    setActionError(undefined);
    try {
      await exportPartyLedgerHistory(shop, partyId, customer);
    } catch (error) {
      setActionError({ key, message: errorMessage(error) });
    } finally {
      exporting.current = null;
      setExportKey('');
    }
  }

  return (
    <section className="panel party-section party-ledger-history" aria-labelledby={headingId}>
      <div className="party-section-heading">
        <h2 id={headingId}>Transaction history</h2>
        {showExport && (
          <Button type="button" variant="secondary" size="sm" disabled={!page?.rows.length || Boolean(exportKey)} onClick={() => void download()}>
            <Download size={16} aria-hidden="true" />{exportKey === key ? 'Preparing CSV…' : 'Export history CSV'}
          </Button>
        )}
      </div>
      {!current && <p className="party-empty" role="status">Loading transaction history…</p>}
      {current?.error && <div className="party-load-error" role="alert">
        <p>{current.error}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => retry(value => value + 1)}>Retry history</Button>
      </div>}
      {actionError?.key === key && <div className="party-load-error" role="alert">
        <p>{actionError.message}</p>
        <Button type="button" variant="ghost" size="sm" onClick={() => retry(value => value + 1)}>Reload history</Button>
      </div>}
      {page && !page.rows.length && <p className="party-empty">No posted transactions.</p>}
      {Boolean(page?.rows.length) && (
        <table role="table" className="party-ledger-table" aria-label="Posted transactions">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col">Date</th><th scope="col">Transaction</th><th scope="col">Due change</th>
              <th scope="col">{paymentLabel}</th><th scope="col">Outstanding</th><th scope="col">Advance balance</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {page?.rows.map(row => (
              <tr key={row.id} role="row">
                <td className="party-ledger-table__date"><time dateTime={row.date}>{formatDisplayDate(row.date)}</time></td>
                <th scope="row">
                  <button
                    type="button"
                    className="party-record-link party-ledger-table__link"
                    aria-label={'View ' + row.description + ' details, ' + formatDisplayDate(row.date)}
                    onClick={event => { trigger.current = event.currentTarget; setDetail({ key, row }); }}
                  >
                    <span dir="auto">{row.description}</span><ChevronRight size={15} aria-hidden="true" />
                  </button>
                  <div className="party-ledger-table__metadata">
                    {row.reference && row.reference !== row.description && <span dir="auto">{row.reference}</span>}
                    <span className="party-ledger-table__status" data-status={row.status}>{row.status}</span>
                  </div>
                </th>
                <LedgerAmount label="Due change" value={movement(row.dueChangeMinor)} />
                <LedgerAmount label={paymentLabel} value={movement(row.cashMinor)} />
                <LedgerAmount label="Outstanding" value={formatPartyAmount(row.runningDueMinor)} balance />
                <LedgerAmount label="Advance balance" value={formatPartyAmount(row.runningAdvanceMinor)} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {page?.hasMore && (
        <div className="party-ledger-history__footer">
          <Button type="button" variant="outline" size="sm" disabled={pagingKey === key} onClick={() => void loadMore()}>
            {pagingKey === key ? 'Loading history…' : 'Load older transactions'}
          </Button>
        </div>
      )}
      <Modal isOpen={Boolean(selected)} title="Transaction details" maxWidth="lg" returnFocusRef={trigger} onClose={() => setDetail(undefined)}>
        {selected && <LedgerDetails row={selected} paymentLabel={paymentLabel} onStockDocument={onStockDocument && (id => {
          setDetail(undefined);
          onStockDocument(id);
        })} />}
      </Modal>
    </section>
  );
}

function LedgerAmount({ label, value, balance }: { label: string; value: string; balance?: boolean }) {
  return <td className="party-ledger-table__amount num" data-balance={balance || undefined}>
    <span aria-hidden="true" className="party-ledger-table__mobile-label">{label}</span>
    {value}
  </td>;
}

function LedgerDetails({ row, paymentLabel, onStockDocument }: { row: PartyLedgerEntry; paymentLabel: string; onStockDocument?: (id: string) => void }) {
  const details = [
    ['Posting date', formatDisplayDate(row.date)], ['Settlement status', row.status],
    ['Source', row.source], ['Reference', row.reference],
    ['Due date', row.dueDate && formatDisplayDate(row.dueDate)], ['Payment account', row.account],
    ['Amount', formatPartyAmount(row.amountMinor)], ['Due change', movement(row.dueChangeMinor)],
    [paymentLabel, movement(row.cashMinor)], ['Advance change', movement(row.advanceChangeMinor)],
    ['Outstanding after posting', formatPartyAmount(row.runningDueMinor)],
    ['Advance after posting', formatPartyAmount(row.runningAdvanceMinor)],
    ['Source ID', row.sourceId],
  ];
  const stockId = row.stockDocumentId;
  return (
    <div className="party-ledger-details">
      <h3 dir="auto">{row.description}</h3>
      <dl>{details.filter(([, value]) => value).map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd dir="auto">{value}</dd></div>
      ))}</dl>
      {row.note && <div className="party-ledger-details__note"><h3>Note</h3><p dir="auto">{row.note}</p></div>}
      {stockId && onStockDocument && <div><Button type="button" variant="secondary" onClick={() => onStockDocument(stockId)}>Open stock document</Button></div>}
    </div>
  );
}

