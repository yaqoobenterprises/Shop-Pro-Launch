import { useCallback, useEffect, useRef, useState } from "react";
import { formatDisplayDate, formatKarachiTime } from "../../lib/dates";
import { formatPaisa } from "../../lib/money";
import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../../lib/security";
import { cashbookRpc } from "../../services/cashbookRpc";
import { requireAuthoritativeCloudRead } from "../../services/ledgerReadPolicy";
import type { CashbookCursor } from "../../services/cashbookReadService";
import type { AccountLedgerEntry, LedgerAccount } from "../../types/ledger";
import { Button } from "../common/Button";
import { Modal } from "../common/Modal";

type Movement = Omit<AccountLedgerEntry, "balance_after_paisa"> & { party_payment_id?: string };
interface Page {
  organizationId: string;
  revision: string;
  asOf: string;
  records: Movement[];
  balancePaisa: number;
  movementTotal: string | null;
  next: CashbookCursor | null;
}

export function AccountStatement({ account, onClose }: { account: LedgerAccount; onClose: () => void }) {
  const [page, setPage] = useState<Page>();
  const [initial, setInitial] = useState<Page>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const cancel = useCallback(() => { request.current++; }, []);
  const load = useCallback(async (previous?: Page) => {
    const epoch = ++request.current;
    setLoading(true);
    try {
      const principal = getSecurityPrincipal();
      await requireAuthoritativeCloudRead(principal, "account statements");
      const { data, error } = await cashbookRpc("cashbook_account_statement", {
        p_account: account.id, p_revision: previous?.revision ?? null, p_cursor: previous?.next ?? null,
      });
      if (error?.code === "PT409") throw new Error("The account changed. Refresh to load a new statement.");
      const result = data as Page | null;
      if (error || !result || !isCurrentSecurityPrincipal(principal) || result.organizationId !== principal?.organizationId ||
          (previous && result.revision !== previous.revision) || !Number.isSafeInteger(result.balancePaisa) ||
          !Array.isArray(result.records) || result.records.some(row => row.account_id !== account.id ||
            row.organization_id !== result.organizationId || !Number.isSafeInteger(row.amount_paisa))) {
        throw new Error("The verified statement is unavailable.");
      }
      if (request.current !== epoch) return;
      if (!previous) setInitial(result);
      setPage(result);
      setError("");
    } catch (error) {
      if (request.current === epoch) { setPage(undefined); setInitial(undefined); setError(error instanceof Error ? error.message : "Statement unavailable."); }
    } finally {
      if (request.current === epoch) setLoading(false);
    }
  }, [account.id]);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);

  return <Modal isOpen onClose={onClose} title={account.name + " statement"}
    description="Posted movements in order of recording. Use the business date to reconcile entries." maxWidth="2xl">
    {initial && <div className="mb-4">
      <p>Posted balance <strong>{formatPaisa(initial.balancePaisa)}</strong></p>
      <p>Verified at {formatKarachiTime(initial.asOf)}</p>
      {initial.movementTotal !== String(initial.balancePaisa) &&
        <p role="alert">The posted balance and recorded movements differ. Review opening balances and corrections.</p>}
    </div>}
    {error && <p aria-label="Statement unavailable">—</p>}
    <div aria-busy={loading}>
      {loading && <span className="sr-only" role="status">Loading movements…</span>}
      {page?.records.length === 0 && <p>No posted movements for this account.</p>}
      {page && page.records.length > 0 && <table className="account-statement w-full text-sm">
        <caption className="sr-only">Posted account movements</caption>
        <thead><tr><th scope="col" className="text-left">Business date</th>
          <th scope="col" className="text-left">Movement</th><th scope="col" className="text-right">Amount</th></tr></thead>
        <tbody>{page.records.map(row => <tr className="border-t" key={row.id}>
          <td className="py-2 pr-2">{formatDisplayDate(row.business_date)}</td>
          <td className="py-2 pr-2"><span className="capitalize">{row.entry_type.toLowerCase().replaceAll("_"," ")}</span>
            <details><summary className="text-xs">Reference</summary>
              <code className="block break-all text-xs">{row.transaction_id ?? row.transfer_id ?? row.inventory_payment_id ?? row.party_payment_id ?? row.id}</code>
            </details>
          </td>
          <td className="text-right num">{row.amount_paisa > 0 ? "+" : "−"}{formatPaisa(Math.abs(row.amount_paisa))}</td>
        </tr>)}</tbody>
      </table>}
    </div>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>{error ? "Retry statement" : "Refresh from newest"}</Button>
      {page?.next && <Button type="button" disabled={loading || Boolean(error)} onClick={() => void load(page)}>Older movements</Button>}
    </div>
  </Modal>;
}
