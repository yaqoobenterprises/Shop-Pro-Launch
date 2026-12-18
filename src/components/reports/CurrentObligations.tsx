import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readCurrentPartyObligations, type CurrentPartyObligations } from "../../services/partyBalanceService";
import { formatCreditAmount } from "../../services/customerCreditService";

export function CurrentObligations() {
  const { user, isDemoMode } = useAuth();
  if (isDemoMode || !user || !["OWNER", "MANAGER"].includes(user.role)) return null;
  return <ObligationSnapshot key={user.id + ":" + user.organization_id} organizationId={user.organization_id} />;
}

function ObligationSnapshot({ organizationId }: { organizationId: string }) {
  const [data, setData] = useState<CurrentPartyObligations>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const epoch = useRef(0);
  const load = useCallback(async () => {
    const request = ++epoch.current;
    setLoading(true); setData(undefined); setError("");
    try {
      const result = await readCurrentPartyObligations();
      if (request === epoch.current) setData(result);
    } catch {
      if (request === epoch.current) setError("Current receivables and payables could not be verified.");
    } finally { if (request === epoch.current) setLoading(false); }
  }, []);
  const cancel = useCallback(() => { epoch.current++; }, []);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);
  useLedgerRefresh(load, organizationId);
  return <section className="r2-panel" aria-label="Current outstanding obligations" aria-busy={loading}>
    <h2>Current receivables &amp; payables</h2>
    <p className="r2-muted">Live outstanding balances across all accounts, independent of the selected report dates and filters. Excludes advances.</p>
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><dt>Accounts receivable</dt><dd className="text-lg font-semibold">{data ? formatCreditAmount(data.receivables.amount) : "—"}</dd></div>
      <div><dt>Accounts payable</dt><dd className="text-lg font-semibold">{data ? formatCreditAmount(data.payables.amount) : "—"}</dd></div>
    </dl>
    {loading && <p role="status">Verifying outstanding balances…</p>}
    {error && <p role="alert">{error} <button type="button" onClick={() => void load()}>Retry</button></p>}
  </section>;
}
