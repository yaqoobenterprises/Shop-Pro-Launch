import { useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { OutboxItem } from "../../data/types";
import { aside, heldItems } from "../../data/outbox";
import { object } from "../../engine/validation";
import { Button } from "../../ui/Button";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { toast } from "../../ui/Toast";
import { Link } from "../navigation";
import { changeFacts, changeSides, changeTitle, changedRecord } from "./change";

/** Review for everything that is not an entry form: a person, item, account, bill, setting, delete, restore or
 *  closing the books. It says what was asked, why it was refused and what still waits, then offers a way on. */
export function ReviewChange({ rejected, onClose }: { rejected: OutboxItem; onClose: () => void }) {
  const book = useBook(b => b)!,
    { book: writes, store } = useWorkspace(),
    p = object(rejected.args.p),
    id = String(p.id ?? "");
  const [name, setName] = useState(String(p.name ?? "")),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    guard = useRef(false);
  const taken = rejected.error?.code === "name_taken",
    record = changedRecord(book, rejected),
    sides = changeSides(book, rejected),
    facts = sides.length ? [] : changeFacts(rejected).filter(([label]) => !(taken && label === "Name"));
  const outbox = store?.getSnapshot().outbox ?? [],
    held = store ? heldItems(outbox, store.getSnapshot()) : new Set<string>();
  const waiting = id
    ? outbox.filter(i => held.has(i.op_id) && JSON.stringify(i.args).includes(id)).length
    : 0;
  const twin =
    taken && !record
      ? rejected.fn === "save_person"
        ? [...book.people.values()].find(
            x => x.kind === p.kind && x.name.toLowerCase() === String(p.name).trim().toLowerCase(),
          )
        : rejected.fn === "save_item"
          ? [...book.items.values()].find(x => x.name.toLowerCase() === String(p.name).trim().toLowerCase())
          : undefined
      : undefined;
  async function run(action: () => Promise<unknown>, done: string) {
    if (guard.current || !writes) return;
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      toast(done);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const same =
    taken &&
    name.trim().toLowerCase() ===
      String(p.name ?? "")
        .trim()
        .toLowerCase();
  const again = () =>
    void run(
      () => writes!.retryChange(rejected.op_id, taken ? { name: name.trim() } : {}),
      sides.length ? "Yours saved" : "Sent again",
    );
  return (
    <Drawer
      title={aside(rejected) ? "Not saved yet" : "Not saved"}
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      footer={
        <>
          <Button
            variant={sides.length ? undefined : "danger"}
            disabled={busy}
            onClick={() =>
              void run(
                () => writes!.discardRejected(rejected.op_id),
                sides.length ? "Nothing changed" : "Discarded",
              )
            }
          >
            {sides.length ? "Keep what is saved" : "Discard"}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={taken && (same || !name.trim())} onClick={again}>
            {taken ? "Save with this name" : sides.length ? "Save mine" : "Try again"}
          </Button>
        </>
      }
    >
      <h3>{changeTitle(book, rejected)}</h3>
      <p role="alert" className="review-message">
        {rejected.error?.message}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {sides.length > 0 && (
        <table className="sides">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Field</span>
              </th>
              <th scope="col">Saved now</th>
              <th scope="col">Yours</th>
            </tr>
          </thead>
          <tbody>
            {sides.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td>{s.now}</td>
                <td>{s.mine}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {facts.length > 0 && (
        <section className="kept-draft" aria-label="What was entered">
          <dl>
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {waiting > 0 && (
        <p className="meta">
          {waiting === 1 ? "1 entry waits" : `${waiting} entries wait`} for this and{" "}
          {waiting === 1 ? "is" : "are"} safe on this device.
        </p>
      )}
      {twin && (
        <div className="review-choice">
          <Button
            disabled={busy}
            onClick={() =>
              void run(() => writes!.useExisting(rejected.op_id, twin.id), `Moved to ${twin.name}`)
            }
          >
            Use the {twin.name} already saved
          </Button>
          <p className="meta">
            Choose this if it is the same {rejected.fn === "save_person" ? "person" : "item"}
            {waiting ? ". What waits moves there" : ""}.
          </p>
        </div>
      )}
      {taken && (
        <form
          onSubmit={e => {
            e.preventDefault();
            if (!same && name.trim()) again();
          }}
        >
          <Field label="Or save it under another name">
            <Input value={name} maxLength={60} onChange={e => setName(e.target.value)} />
          </Field>
        </form>
      )}
      {rejected.error?.code === "has_balance" && rejected.fn === "save_person" && record && (
        <p>
          <Link href={`/people?id=${record.id}`}>Open {record.name}</Link>
        </p>
      )}
    </Drawer>
  );
}
