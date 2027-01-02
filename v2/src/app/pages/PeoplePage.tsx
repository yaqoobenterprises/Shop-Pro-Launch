import { PersonAvatar, usePersonPhotoPath, useUsedPresets } from "../PersonAvatar";
import { useMemo, useState } from "react";
import { useBook, useRejected, useSavePerson, useWorkspace } from "../../data/hooks";
import { refused } from "../../data/outbox";
import { refs } from "../../engine/validation";
import { Badge } from "../../ui/Badge";
import { changeTitle } from "../daily/change";
import type { Person } from "../../engine/types";
import { pendingCount, peopleSummary, personStatement } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { KpiStrip } from "../../ui/KpiStrip";
import { Card } from "../../ui/Card";
import { Table } from "../../ui/Table";
import { PhotoButton, PhotoPicker } from "../PhotoPicker";
import { personPhotoPath, removePhoto, uploadPhoto } from "../../data/photos";
import { Button } from "../../ui/Button";
import { Menu } from "../../ui/Menu";
import { SearchInput } from "../../ui/Input";
import { Empty } from "../../ui/Empty";
import { toast } from "../../ui/Toast";
import { Link, useRouter } from "../navigation";
import { describeEntry } from "../describe";
import { PersonDrawer, personLabels } from "../daily/PersonDrawer";
import {
  EntryNumber,
  HeaderActions,
  NotSavedTag,
  PendingNote,
  dateLabel,
  money,
  useQuery,
} from "../daily/shared";
import { download, fileName, statementCsv, statementOf, printStatement, reminderText } from "../daily/export";
export default function PeoplePage() {
  const book = useBook(b => b)!,
    router = useRouter(),
    { params, set } = useQuery(),
    save = useSavePerson();
  const [photoOpen, setPhotoOpen] = useState(false);
  const [adding, setAdding] = useState(false),
    [editing, setEditing] = useState<Person | null>(null);
  const { book: writes } = useWorkspace(),
    notSavedItems = useRejected();
  const id = params.get("id"),
    kind = params.get("kind") ?? "all",
    q = params.get("q") ?? "",
    archived = params.get("archived") === "1";
  const report = useMemo(() => peopleSummary(book, book.today), [book]);
  const person = id ? book.people.get(id) : undefined,
    balance = report.rows.find(r => r.person.id === id);
  // What this person shows now, and every avatar someone else already wears.
  const shownPhoto = usePersonPhotoPath(person),
    used = useUsedPresets(shownPhoto);
  const pending = pendingCount(book, { from: "2000-01-01", to: book.today });
  // An archived person with money still open (a deleted payment, for example) is never left out of sight.
  const listed = report.rows.filter(r => archived || !r.person.archived_at || r.balance || r.advance);
  const counts = (k: string) => listed.filter(r => k === "all" || r.person.kind === k).length;
  const rows = listed
    .filter(
      r =>
        (kind === "all" || r.person.kind === kind) &&
        `${r.person.name} ${r.person.phone ?? ""}`.toLowerCase().includes(q.toLowerCase()),
    )
    .map(r => ({
      ...r,
      id: r.person.id,
      name: r.person.name,
      type: personLabels[r.person.kind],
      phone: r.person.phone ?? "",
    }));
  const stmt = person ? personStatement(book, person, { from: "2000-01-01", to: book.today }) : null;
  const notSaved = person
    ? notSavedItems.filter(
        i =>
          // What was only set aside is in this balance already.
          refused(i) &&
          (refs(i.args, "person_id").includes(person.id) ||
            (i.args.p as { id?: string } | undefined)?.id === person.id),
      )
    : [];
  const own = person
    ? [...book.entries.values()].filter(e => e.pending && e.person_ids.includes(person.id)).length
    : 0;
  const statement = () => {
    const confirmed = writes?.confirmed();
    return person && confirmed ? statementOf(book, confirmed, person) : null;
  };
  async function archive(value: boolean) {
    if (!person || !writes) return;
    if (value && balance && (balance.balance || balance.advance)) {
      toast(`Settle ${person.name}'s balance before archiving`);
      return;
    }
    try {
      const outcome = await writes.outcome(await save({ id: person.id, archived: value }));
      if (outcome === "done") toast(value ? `${person.name} archived` : `${person.name} restored`);
      else if (outcome === "waiting")
        toast(
          value
            ? "Saved on this device. Archived for everyone when it syncs"
            : "Saved on this device. Restored for everyone when it syncs",
        );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save. Try again.");
    }
  }
  async function copyReminder() {
    if (!person || !balance) return;
    const text = reminderText(person.name, book.organization.name, balance.balance);
    try {
      await navigator.clipboard.writeText(text);
      toast("Reminder copied");
    } catch {
      toast(text);
    }
  }
  const parts = balance
    ? (
        [
          ["Receivable", balance.receivable],
          ["Advance received", balance.customerAdvance],
          ["Payable", balance.payable],
          ["Advance paid", balance.supplierAdvance],
          ["Loan", balance.loan],
        ] as const
      ).filter(([, v]) => v)
    : [];
  const action =
    person?.kind === "customer"
      ? ["receive", "Receive payment"]
      : person?.kind === "supplier"
        ? ["pay", "Make payment"]
        : ["loan_out", "Repay loan"];
  return (
    <div className="daily-stack">
      <HeaderActions>
        {person ? (
          <>
            <Button onClick={() => setEditing(person)}>Edit</Button>
            <Menu
              trigger={<Button>More</Button>}
              items={[
                {
                  label:
                    person.kind === "customer"
                      ? "Sale on credit"
                      : person.kind === "supplier"
                        ? "Purchase on credit"
                        : "Loan received",
                  onSelect: () =>
                    router.navigate(
                      `/entry?kind=${person.kind === "customer" ? "sale" : person.kind === "supplier" ? "purchase" : "loan_in"}&person=${person.id}&method=credit`,
                    ),
                },
                { label: "Ledger", onSelect: () => router.navigate(`/ledger?person=${person.id}`) },
                { label: "Copy reminder", onSelect: () => void copyReminder() },
                {
                  label: person.archived_at ? "Restore" : "Archive",
                  onSelect: () => {
                    void archive(!person.archived_at);
                  },
                },
              ]}
            />
            <Link className="button primary md" href={`/entry?kind=${action[0]}&person=${person.id}`}>
              {action[1]}
            </Link>
          </>
        ) : !id ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add person
          </Button>
        ) : null}
      </HeaderActions>
      {id && !person ? (
        <Empty title="This person no longer exists" action={<Link href="/people">People</Link>} />
      ) : person && balance && stmt ? (
        <>
          <div className="person-hero">
            <Link href="/people">← People</Link>
            <div className="row">
              <PhotoButton
                name={person.name}
                path={shownPhoto}
                label={`Change photo for ${person.name}`}
                onClick={() => setPhotoOpen(true)}
              />
              <div>
                <h2>{person.name}</h2>
                <p className="meta">
                  {personLabels[person.kind]}
                  {person.phone ? ` · ${person.phone}` : ""}
                  {person.archived_at ? " · Archived" : ""}
                </p>
              </div>
            </div>
          </div>
          {notSaved.length > 0 && (
            <div className="review-message person-review" role="status">
              <span>
                {notSaved.length === 1
                  ? `${changeTitle(book, notSaved[0]!)} was not saved, so this balance may be missing it.`
                  : `${notSaved.length} changes for ${person.name} were not saved, so this balance may be missing them.`}
              </span>
              <Button size="sm" onClick={() => set({ review: notSaved[0]!.op_id })}>
                Review
              </Button>
            </div>
          )}
          {person.archived_at && (balance.balance !== 0 || balance.advance !== 0) && (
            <div className="review-message person-review" role="status">
              <span>{person.name} is archived but has an open balance.</span>
              <Button size="sm" onClick={() => void archive(false)}>
                Restore
              </Button>
            </div>
          )}
          <PhotoPicker
            open={photoOpen}
            onOpenChange={setPhotoOpen}
            title={`Photo · ${person.name}`}
            name={person.name}
            path={shownPhoto}
            saved={person.photo_path}
            used={used}
            onSave={async photo => {
              const previous = person.photo_path;
              if (typeof photo === "string") await save({ id: person.id, photo_path: photo });
              else if (photo) {
                const path = personPhotoPath(book.organization.id, person.id);
                await uploadPhoto(path, photo);
                await save({ id: person.id, photo_path: path });
              } else await save({ id: person.id, photo_path: null });
              void removePhoto(previous);
              toast(typeof photo === "string" ? "Avatar saved" : photo ? "Photo saved" : "Photo removed");
            }}
          />
          <div>
            <KpiStrip
              cells={[
                {
                  label: balance.balance >= 0 ? "Owes you" : "You owe",
                  paisa: Math.abs(balance.balance),
                  meta: personLabels[person.kind],
                },
                { label: "Credit volume this FY", paisa: stmt.volume, meta: "Financial year to date" },
              ]}
            />
            <PendingNote count={own} />
          </div>
          {/* The split only helps when a person has more than one kind of balance; one part just repeats the figure above. */}
          {parts.length > 1 && (
            <div className="person-parts">
              {parts.map(([label, value]) => (
                <div key={label}>
                  <span className="meta">{label}</span>
                  <strong className="number">{money(Number(value))}</strong>
                </div>
              ))}
            </div>
          )}
          <Card
            title="Statement"
            action={
              <div className="row">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const s = statement();
                    if (s) download(`statement-${fileName(person.name)}-${book.today}.csv`, statementCsv(s));
                  }}
                >
                  CSV
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const s = statement();
                    if (s && !printStatement(book, person, s)) toast("Allow pop-ups to print the statement");
                  }}
                >
                  Print
                </Button>
              </div>
            }
          >
            <Table
              label="Person statement"
              data={stmt.rows
                .map((r, i) => ({ ...r, id: String(i) }))
                .filter(r => r.entry_id || r.debit || r.credit || r.balance)
                .reverse()}
              onRowClick={r => {
                if (r.entry_id) set({ view: r.entry_id });
              }}
              columns={[
                {
                  key: "date",
                  label: "Date",
                  mobile: "meta",
                  render: r => (r.entry_id || r.date > "2000-01-01" ? dateLabel(r.date) : ""),
                },
                {
                  key: "entry_no",
                  label: "No",
                  render: r => (r.entry_id ? <EntryNumber entry={book.entries.get(r.entry_id)!} /> : null),
                },
                {
                  key: "memo",
                  label: "Details",
                  mobile: "title",
                  render: r =>
                    r.entry_id ? (
                      <>
                        {describeEntry(book, book.entries.get(r.entry_id)!).title}{" "}
                        <NotSavedTag id={r.entry_id} />
                      </>
                    ) : (
                      r.memo
                    ),
                },
                {
                  key: "account_id",
                  label: "Account",
                  render: r => (r.account_id ? book.accounts.get(r.account_id)?.name : ""),
                },
                {
                  key: "debit",
                  label: "Debit (Rs)",
                  numeric: true,
                  render: r => (r.debit ? formatMoney(r.debit) : ""),
                },
                {
                  key: "credit",
                  label: "Credit (Rs)",
                  numeric: true,
                  render: r => (r.credit ? formatMoney(r.credit) : ""),
                },
                { key: "balance", label: "Balance (Rs)", numeric: true, render: r => formatMoney(r.balance) },
              ]}
            />
            <p className="statement-closing">
              Closing balance <strong className="number">{money(stmt.closing)}</strong>
            </p>
            {own > 0 && (
              <p className="meta pending-note">
                Includes {own} {own === 1 ? "change" : "changes"} waiting to sync. CSV and Print leave{" "}
                {own === 1 ? "it" : "them"} out
              </p>
            )}
          </Card>
        </>
      ) : (
        <>
          <div>
            <KpiStrip
              cells={[
                { label: "Receivable", paisa: report.receivable, meta: "Customers" },
                { label: "Payable", paisa: report.payable, meta: "Suppliers & lenders" },
                { label: "Net", paisa: report.net, meta: "After advances" },
              ]}
            />
            <PendingNote count={pending} />
          </div>
          <div className="daily-toolbar">
            <div className="filter-chips">
              {[
                ["all", "All"],
                ["customer", "Customers"],
                ["supplier", "Suppliers"],
                ["lender", "Lenders"],
              ].map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className="filter-chip"
                  aria-pressed={kind === value}
                  onClick={() => set({ kind: value === "all" ? null : value! })}
                >
                  {label} <span className="meta">{counts(value!)}</span>
                </button>
              ))}
            </div>
            <SearchInput
              aria-label="Search people"
              placeholder="Search name or phone"
              value={q}
              onChange={e => set({ q: e.target.value || null }, true)}
            />
            {(archived || [...book.people.values()].some(p => p.archived_at)) && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={e => set({ archived: e.target.checked ? "1" : null }, true)}
                />
                Show archived
              </label>
            )}
          </div>
          <Card>
            <Table
              label="People"
              data={rows}
              onRowClick={r => set({ id: r.id, q: null, kind: null })}
              columns={[
                {
                  key: "name",
                  label: "Name",
                  render: r => (
                    <span className="row">
                      <PersonAvatar
                        person={book.people.get(r.id) ?? { id: r.id, name: r.name, photo_path: null }}
                      />
                      <strong>{r.name}</strong>
                      {r.person.archived_at && <Badge>Archived</Badge>}
                    </span>
                  ),
                },
                { key: "type", label: "Type", mobile: "meta" },
                { key: "phone", label: "Phone" },
                { key: "receivable", label: "Receivable", numeric: true, render: r => dash(r.receivable) },
                { key: "payable", label: "Payable", numeric: true, render: r => dash(r.payable || r.loan) },
                { key: "advance", label: "Advance", numeric: true, render: r => dash(r.advance) },
                { key: "balance", label: "Balance (Rs)", numeric: true, render: r => formatMoney(r.balance) },
              ]}
            />
            <PendingNote count={pending} />
          </Card>
        </>
      )}
      {(adding || editing) && (
        <PersonDrawer
          person={editing ?? undefined}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/** A zero balance reads as a dash, so the amounts that matter stand out. */
function dash(paisa: number) {
  return paisa ? (
    formatMoney(paisa)
  ) : (
    <span className="meta" aria-label="None">
      —
    </span>
  );
}
