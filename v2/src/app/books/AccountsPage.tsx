import { useRef, useState } from "react";
import { LockKeyhole, Clock3 } from "lucide-react";
import { useBook, useSaveAccount } from "../../data/hooks";
import type { Account } from "../../engine/types";
import { accountsReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { Table } from "../../ui/Table";
import { Drawer } from "../../ui/Drawer";
import { Card } from "../../ui/Card";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { Link, useRouter } from "../navigation";
import { HeaderActions, ReportNote, useQuery, money } from "./common";
const labels = {
  asset: "Assets",
  liability: "Liabilities",
  equity: "Equity",
  income: "Income",
  expense: "Expenses",
};
export default function AccountsPage() {
  const book = useBook(b => b)!,
    router = useRouter(),
    { params, set } = useQuery();
  const [editing, setEditing] = useState<Account | null | undefined>(undefined),
    archived = params.get("archived") === "1";
  const groups = accountsReport(book, book.today, archived);
  return (
    <div className="daily-stack">
      <HeaderActions>
        <Button variant="primary" onClick={() => setEditing(null)}>
          Add account
        </Button>
      </HeaderActions>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={archived}
          onChange={e => set({ archived: e.target.checked ? "1" : null })}
        />
        Show archived
      </label>
      {groups.map(g => (
        <Card key={g.type} title={labels[g.type]} className="accounts-card">
          <Table
            label={labels[g.type]}
            data={g.rows.map(r => ({ ...r, id: r.account_id }))}
            onRowClick={r => router.navigate(`/ledger?account=${r.id}`)}
            columns={[
              {
                key: "code",
                label: "Code",
                mobile: "meta",
                render: r =>
                  r.code > 0 ? (
                    r.code
                  ) : (
                    <span role="img" aria-label="Waiting to sync">
                      <Clock3 />
                    </span>
                  ),
              },
              {
                key: "name",
                label: "Name",
                mobile: "title",
                render: r => (
                  <span className="row">
                    <Link href={`/ledger?account=${r.id}`}>{r.name}</Link>
                    {r.account.is_system && (
                      <span className="system-mark" title="Built-in account, used by quick entries">
                        <LockKeyhole aria-hidden="true" />
                        <span className="sr-only">Built-in account</span>
                      </span>
                    )}
                    {r.account.archived_at && <span className="meta">Archived</span>}
                  </span>
                ),
              },
              { key: "balance", label: "Balance (Rs)", numeric: true, render: r => formatMoney(r.balance) },
              {
                key: "id",
                label: "Actions",
                mobile: "action",
                render: r =>
                  !r.account.is_system ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => {
                        e.stopPropagation();
                        setEditing(r.account);
                      }}
                      aria-label={`Edit ${r.name}`}
                    >
                      Edit
                    </Button>
                  ) : null,
              },
            ]}
          />
          <div className="transaction-footer">
            <strong>{labels[g.type]} total</strong>
            <strong className="number">{money(g.total)}</strong>
          </div>
          <ReportNote />
        </Card>
      ))}
      {editing !== undefined && (
        <AccountDrawer account={editing ?? undefined} onClose={() => setEditing(undefined)} />
      )}
    </div>
  );
}
export function AccountDrawer({ account, onClose }: { account?: Account; onClose: () => void }) {
  const save = useSaveAccount(),
    [name, setName] = useState(account?.name ?? ""),
    [type, setType] = useState("income"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const guard = useRef(false),
    id = useRef(account?.id ?? crypto.randomUUID());
  async function submit(archived?: boolean) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      if (account?.is_system) throw new Error("This account cannot be changed here");
      if (!name.trim()) throw new Error("Enter an account name");
      await save({
        id: id.current,
        name: name.trim(),
        ...(account ? {} : type === "bank" ? { bank: true } : { type }),
        ...(archived === undefined ? {} : { archived }),
      });
      toast(account ? "Account saved" : "Account queued · code assigned after sync");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Drawer
      title={account ? "Edit account" : "Add account"}
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          {account && !account.is_system && (
            <Button variant="ghost" disabled={busy} onClick={() => void submit(!account.archived_at)}>
              {account.archived_at ? "Restore" : "Archive"}
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={account?.is_system}
            onClick={() => void submit()}
          >
            Save account
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <Field label="Account name">
          <Input autoFocus value={name} maxLength={60} onChange={e => setName(e.target.value)} />
        </Field>
        {!account && (
          <Field label="Type">
            <Select
              aria-label="Account type"
              value={type}
              onValueChange={setType}
              options={[
                ...Object.entries(labels).map(([value, label]) => ({ value, label })),
                { value: "bank", label: "Bank account" },
              ]}
            />
          </Field>
        )}
        {account ? (
          <p className="meta">
            {account.code ? `Code ${account.code}` : "Waiting to sync"} · {labels[account.type]}
          </p>
        ) : (
          <p className="meta">The account code is assigned after sync.</p>
        )}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}
