import { AutoGrowTextarea } from "../common/AutoGrowTextarea";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { getKarachiBusinessDate } from "../../lib/dates";
import { formatPaisa } from "../../lib/money";
import { previewPaperRegister, type PaperRegisterRow, type RegisterPreview } from "../../lib/paperRegisterCsv";
import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../../lib/security";
import { cashbookRpc } from "../../services/cashbookRpc";
import { requireAuthoritativeCloudRead } from "../../services/ledgerReadPolicy";
import { ledgerService } from "../../services/ledgerService";
import type { Category, LedgerAccount } from "../../types/ledger";
import { Modal } from "../common/Modal";
import { Select } from "../common/Select";

interface Progress { id: string; accountId: string; organizationId: string; posted: number; total: number }

async function postBatch(accountId: string, rows: PaperRegisterRow[], update: (progress: Progress) => void) {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "paper register imports");
  function confirmed(data: unknown, previous?: Progress) {
    const batch = data as Progress | null;
    if (!batch || !isCurrentSecurityPrincipal(principal) || batch.organizationId !== principal?.organizationId ||
        batch.accountId !== accountId || batch.total !== rows.length || !batch.id || !Number.isSafeInteger(batch.posted) ||
        batch.posted < 0 || batch.posted > batch.total ||
        (previous && (batch.id !== previous.id || batch.posted <= previous.posted))) {
      throw new Error("Import progress could not be verified. Retry the same register.");
    }
    update(batch);
    return batch;
  }
  const prepared = await cashbookRpc("prepare_paper_register", { p_account: accountId, p_rows: rows });
  if (prepared.error) throw new Error(prepared.error.message);
  let batch = confirmed(prepared.data);
  while (batch.posted < batch.total) {
    if (!isCurrentSecurityPrincipal(principal)) throw new Error("Session changed. Reopen the same register to resume.");
    const next = await cashbookRpc("commit_paper_register", { p_batch: batch.id, p_expected: batch.posted });
    if (next.error) throw new Error(next.error.message);
    batch = confirmed(next.data, batch);
  }
}

export function PaperRegisterImportModal({ onClose, onImportComplete }: { onClose: () => void; onImportComplete: () => void }) {
  const { user, isCloudAccount } = useAuth();
  const mayPost = isCloudAccount && (user?.role === "OWNER" || user?.role === "MANAGER");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<RegisterPreview[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [account, setAccount] = useState("");
  const [progress, setProgress] = useState<Progress>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const running = useRef(false);
  const complete = progress && progress.total === progress.posted;
  const valid = preview.length > 0 && preview.every(item => item.row);
  useEffect(() => {
    let active = true;
    void Promise.all([ledgerService.getPaymentAccounts(), ledgerService.getCategories()]).then(([accounts, cats]) => {
      if (!active) return;
      setAccounts(accounts);
      setCategories(cats);
      setAccount(accounts.find(item => item.is_default)?.id || accounts[0]?.id || "");
    }).catch(() => { if (active) setError("Could not load accounts and categories."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);
  async function post() {
    if (running.current || !mayPost || !valid || !account || complete) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await postBatch(account, preview.flatMap(item => item.row ?? []), setProgress);
      onImportComplete();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The import is paused. Retry with the same register.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return <Modal isOpen isBusy={busy} onClose={onClose} title="Paper Register CSV Import"
    description="Review the rows and the selected account before posting." maxWidth="2xl">
    <div className="space-y-4" aria-busy={busy}>
      <p>Paste date, description, amount in rupees, and optional income or expense type. Negative amounts are expenses.</p>
      {!mayPost && <p>Preview is available. Posting requires an online shop owner or manager.</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !accounts.length && <button type="button" className="button button-secondary"
        onClick={() => { setLoading(true); setError(""); setRetry(retry + 1); }}>Retry accounts</button>}
      <label className="block">Payment account
        <Select aria-label="Import payment account" disabled={loading || busy || Boolean(progress)} value={account}
          onChange={event => setAccount(event.target.value)}>
          {!accounts.length && <option value="">No accounts loaded</option>}
          {accounts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </Select>
      </label>
      <label className="block">Register CSV
        <AutoGrowTextarea className="input min-h-28 w-full" value={text} disabled={busy || Boolean(progress)}
          onChange={event => { setText(event.target.value); setPreview([]); setError(""); }} />
      </label>
      <button type="button" className="button button-secondary" disabled={!text.trim() || loading || busy || Boolean(progress)}
        onClick={() => {
          setError("");
          try {
            const rows = previewPaperRegister(text, getKarachiBusinessDate(), categories);
            if (!rows.length) setError("No register rows found.");
            setPreview(rows);
          } catch (failure) {
            setPreview([]);
            setError(failure instanceof Error ? failure.message : "The CSV could not be read.");
          }
        }}>Preview entries</button>
      {preview.length > 0 && <div>
        <p role="status">{preview.length} rows · {preview.filter(item => !item.row).length} need correction</p>
        <ul className="max-h-48 overflow-auto" aria-label="Register preview">
          {(valid ? preview.slice(0, 50) : preview.filter(item => !item.row).slice(0, 50)).map(item =>
            <li key={item.rowNumber}>{item.row ? [item.row.date,item.row.description,item.row.type,formatPaisa(item.row.amountPaisa)].join(" · ")
              : "Row " + item.rowNumber + " · " + item.error}</li>)}
        </ul>
        {preview.length > 50 && <p>Showing up to the first 50 matching preview rows.</p>}
      </div>}
      {progress && <p role="status">{progress.posted.toLocaleString()} of {progress.total.toLocaleString()} entries posted.</p>}
      <button type="button" className="button button-primary" disabled={!mayPost || !valid || !account || busy || Boolean(complete)}
        onClick={() => void post()}>{busy ? "Posting register…" : complete ? "Register posted" : progress ? "Resume import" : "Post register"}</button>
    </div>
  </Modal>;
}
