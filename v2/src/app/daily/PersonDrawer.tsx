import { useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Person, PersonKind } from "../../engine/types";
import { EngineError } from "../../engine/types";
import { parseAmount } from "../../lib/money";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AmountInput } from "../../ui/AmountInput";
import { Segmented } from "../../ui/Segmented";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { Avatar } from "../../ui/Avatar";
import { Shuffle } from "lucide-react";
import { useAccountPhotoPath } from "../../data/photos";
import { presetSrc, randomPreset } from "../../lib/avatars.art";
import { pickNewPreset, useUsedPresets } from "../PersonAvatar";
import { personLabels } from "../describe";
import { ReviewChange } from "./ReviewChange";
export { personLabels };
export function PersonDrawer({
  person,
  kind: initialKind = "customer",
  onClose,
  onSaved,
}: {
  person?: Person;
  kind?: PersonKind;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const book = useBook(b => b)!,
    { book: writes, store } = useWorkspace();
  // The person as this form got them: a newer change from another device is compared with it when saving.
  const [opened] = useState(person),
    [review, setReview] = useState<string | null>(null);
  const [name, setName] = useState(person?.name ?? ""),
    [phone, setPhone] = useState(person?.phone ?? ""),
    [note, setNote] = useState(person?.note ?? "");
  const [kind, setKind] = useState<PersonKind>(initialKind),
    [side, setSide] = useState(initialKind === "customer" ? "dr" : "cr");
  const [amount, setAmount] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<Record<string, string>>({});
  const guard = useRef(false),
    ids = useRef({ person: crypto.randomUUID(), opening: crypto.randomUUID() });
  // A new person gets a free avatar straight away; Shuffle picks another free one.
  const account = useAccountPhotoPath(),
    used = useUsedPresets(),
    [preset, setPreset] = useState(() => pickNewPreset(book, account));
  async function save() {
    if (guard.current || !writes) return;
    guard.current = true;
    setBusy(true);
    setError({});
    try {
      if (!name.trim()) throw new EngineError("name", "Enter a name");
      if (opened) {
        const held = await writes.saveDetails("save_person", opened.id, opened, {
          name: name.trim(),
          phone: phone.trim(),
          note: note.trim(),
        });
        if (held) {
          setReview(held);
          return;
        }
      } else {
        const parsed = amount.trim() ? parseAmount(amount) : { ok: true as const, paisa: 0 };
        if (!parsed.ok) throw new EngineError("opening", "Enter an opening amount");
        const role =
          kind === "lender"
            ? "loan"
            : kind === "customer"
              ? side === "dr"
                ? "receivable"
                : "customer_advance"
              : side === "dr"
                ? "supplier_advance"
                : "payable";
        await writes.addPerson(
          { id: ids.current.person, name: name.trim(), kind, phone: phone.trim(), photo_path: preset },
          parsed.paisa
            ? {
                id: ids.current.opening,
                kind: "opening",
                date: book.today,
                memo: "Opening balance",
                input: {
                  account_id: book.roleAccount(role).id,
                  person_id: ids.current.person,
                  amount: parsed.paisa,
                  side: kind === "lender" ? "cr" : side,
                },
              }
            : undefined,
        );
      }
      toast(person ? "Saved" : `${name.trim()} added`);
      onSaved?.(person?.id ?? ids.current.person);
      onClose();
    } catch (e) {
      setError({
        [e instanceof EngineError ? (e.field ?? e.code) : "form"]:
          e instanceof Error ? e.message : "Could not save. Try again.",
      });
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const refused = review ? store?.getSnapshot().outbox.find(i => i.op_id === review) : undefined;
  if (refused) return <ReviewChange rejected={refused} onClose={onClose} />;
  return (
    <Drawer
      title={person ? "Edit person" : "Add person"}
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {person ? "Save" : "Add person"}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        {error.form && (
          <p className="error" role="alert">
            {error.form}
          </p>
        )}
        {!person && (
          <div className="new-avatar">
            <Avatar name={name || "New person"} src={presetSrc(preset)} size={64} />
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setPreset(randomPreset(preset, Math.random, used))}
            >
              <Shuffle size={16} />
              Shuffle avatar
            </Button>
          </div>
        )}
        <Field label="Name" error={error.name}>
          <Input value={name} maxLength={60} onChange={e => setName(e.target.value)} autoFocus />
        </Field>
        {!person && (
          <div className="field">
            <span className="field-label">Type</span>
            <Segmented
              label="Person type"
              value={kind}
              onValueChange={v => {
                setKind(v);
                setSide(v === "customer" ? "dr" : "cr");
              }}
              options={Object.entries(personLabels).map(([value, label]) => ({
                value: value as PersonKind,
                label,
              }))}
            />
          </div>
        )}
        <Field label="Phone">
          <Input type="tel" value={phone} maxLength={30} onChange={e => setPhone(e.target.value)} />
        </Field>
        {person ? (
          <Field label="Note" error={error.memo}>
            <Input value={note} maxLength={200} onChange={e => setNote(e.target.value)} />
          </Field>
        ) : (
          <>
            <Field label="Opening balance" error={error.opening ?? error.amount}>
              <AmountInput optional textValue={amount} onTextChange={setAmount} onValueChange={() => {}} />
            </Field>
            <Segmented
              label="Opening balance direction"
              value={kind === "lender" ? "cr" : side}
              onValueChange={setSide}
              options={
                kind === "lender"
                  ? [{ value: "cr", label: "I owe them" }]
                  : [
                      { value: "dr", label: "They owe me" },
                      { value: "cr", label: "I owe them" },
                    ]
              }
            />
          </>
        )}
        <button type="submit" hidden aria-hidden="true" />
      </form>
    </Drawer>
  );
}
