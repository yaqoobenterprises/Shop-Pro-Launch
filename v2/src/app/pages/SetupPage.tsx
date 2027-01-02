import { useRef, useState, type FormEvent } from "react";
import { useRuntime, useSession } from "../../data/hooks";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AmountInput } from "../../ui/AmountInput";
import { parseAmount } from "../../lib/money";
import { AuthFrame } from "../AuthFrame";
import { SetupWorkflow } from "../setup";
import { authMessage } from "../auth-errors";
import { useRouter } from "../navigation";
export default function SetupPage() {
  const runtime = useRuntime(),
    session = useSession(),
    router = useRouter();
  const workflow = useRef<SetupWorkflow | null>(null);
  workflow.current ??= new SetupWorkflow(runtime);
  const saved = workflow.current.draft();
  const [owner, setOwner] = useState(saved?.owner ?? String(session?.user.user_metadata?.name ?? ""));
  const [name, setName] = useState(saved?.name ?? ""),
    [bankName, setBankName] = useState(saved?.bankName ?? "");
  const [cash, setCash] = useState(saved?.cash ?? 0),
    [bank, setBank] = useState(saved?.bank ?? 0);
  const [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<Record<string, string>>({});
  const locked = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const values = new FormData(event.currentTarget),
      next: Record<string, string> = {};
    const amount = (field: string) => {
      const text = String(values.get(field) ?? "").trim();
      if (!text) return 0;
      const parsed = parseAmount(text);
      if (!parsed.ok) {
        next[field] = "Enter an amount";
        return 0;
      }
      return parsed.paisa;
    };
    const cashAmount = amount("cash"),
      bankAmount = amount("bank");
    if (!name.trim()) next.name = "Enter the business name";
    if (!owner.trim()) next.owner = "Enter your name";
    setErrors(next);
    if (Object.keys(next).length) return;
    locked.current = true;
    setBusy(true);
    try {
      await workflow.current!.run({ name, owner, cash: cashAmount, bank: bankAmount, bankName });
      router.navigate("/overview", true);
    } catch (error) {
      setErrors({ name: authMessage(error) });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <AuthFrame title="Set up your business">
      <p className="auth-description">
        These become your opening balances. You can add customers, suppliers and stock after this.
      </p>
      <form className="auth-form" noValidate onSubmit={submit}>
        <Field
          label="Business name"
          error={errors.name}
          hint="As your customers know it, for example Yaqoob Enterprises"
        >
          <Input
            autoComplete="organization"
            value={name}
            onChange={e => setName(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Field label="Your name" error={errors.owner}>
          <Input autoComplete="name" value={owner} onChange={e => setOwner(e.target.value)} disabled={busy} />
        </Field>
        <div className="opening-fields">
          <Field label="Cash in hand" error={errors.cash} hint="Count the drawer today">
            <AmountInput name="cash" optional value={cash} onValueChange={setCash} disabled={busy} />
          </Field>
          <Field label="Bank balance" error={errors.bank} hint="From your bank app">
            <AmountInput name="bank" optional value={bank} onValueChange={setBank} disabled={busy} />
          </Field>
        </div>
        <Field label="Bank name (optional)" hint="For example Meezan Bank or UBL">
          <Input
            autoComplete="off"
            value={bankName}
            onChange={e => setBankName(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Button type="submit" variant="primary" loading={busy}>
          Open my books
        </Button>
      </form>
    </AuthFrame>
  );
}
