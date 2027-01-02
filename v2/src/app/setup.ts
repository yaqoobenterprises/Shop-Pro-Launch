import type { DataRuntime } from "../data/runtime";
import { AppError, appError } from "../data/supabase";
import { formatMoney, parseAmount } from "../lib/money";
export interface SetupInput {
  name: string;
  owner: string;
  cash: number;
  bank: number;
  bankName: string;
}
export class SetupWorkflow {
  private running?: Promise<void>;
  private attempt?: { name: string; before: Set<string> };
  private business?: string;
  private readonly cashId: string;
  private readonly bankId: string;
  private input?: SetupInput;
  private key: string;
  private renamed = false;
  private date?: string;
  constructor(
    private runtime: DataRuntime,
    private online = () => navigator.onLine,
    private storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = typeof localStorage ===
    "undefined"
      ? undefined
      : localStorage,
  ) {
    this.key = `v2-setup:${runtime.auth.session$.getSnapshot()?.user.id ?? ""}`;
    let saved:
      | {
          input?: SetupInput;
          cashId?: string;
          bankId?: string;
          business?: string;
          date?: string;
          renamed?: boolean;
          attempt?: { name: string; before: string[] };
        }
      | undefined;
    try {
      saved = JSON.parse(storage?.getItem(this.key) ?? "null") ?? undefined;
      const uuid = (value: unknown) =>
        typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
      if (
        saved &&
        (!uuid(saved.cashId) ||
          !uuid(saved.bankId) ||
          !saved.input ||
          typeof saved.input.name !== "string" ||
          typeof saved.input.owner !== "string" ||
          typeof saved.input.bankName !== "string" ||
          !Number.isSafeInteger(saved.input.cash) ||
          !Number.isSafeInteger(saved.input.bank) ||
          (saved.business !== undefined && !uuid(saved.business)) ||
          !saved.attempt ||
          saved.attempt.name !== saved.input.name ||
          !Array.isArray(saved.attempt.before) ||
          !saved.attempt.before.every(uuid))
      )
        throw new Error("Invalid setup draft");
    } catch {
      throw new AppError("storage", "Your saved setup could not open. Reload to try again");
    }
    this.cashId = saved?.cashId ?? crypto.randomUUID();
    this.bankId = saved?.bankId ?? crypto.randomUUID();
    this.input = saved?.input;
    this.business = saved?.business;
    this.date = saved?.date;
    this.renamed = saved?.renamed ?? false;
    if (saved?.attempt) this.attempt = { name: saved.attempt.name, before: new Set(saved.attempt.before) };
  }
  draft() {
    return this.input;
  }
  private save() {
    this.storage?.setItem(
      this.key,
      JSON.stringify({
        input: this.input,
        cashId: this.cashId,
        bankId: this.bankId,
        business: this.business,
        date: this.date,
        renamed: this.renamed,
        attempt: this.attempt && { name: this.attempt.name, before: [...this.attempt.before] },
      }),
    );
  }
  run(input: SetupInput) {
    return (this.running ??= this.perform(input).finally(() => {
      this.running = undefined;
    }));
  }
  private async perform(input: SetupInput) {
    if (!this.online())
      throw new AppError("network", "No internet. Check the connection and try again", true);
    const name = input.name.trim(),
      owner = input.owner.trim();
    if (!name || !owner) throw new AppError("name", "Enter the business name and your name");
    for (const amount of [input.cash, input.bank])
      if (!Number.isSafeInteger(amount) || (amount !== 0 && !parseAmount(formatMoney(amount)).ok))
        throw new AppError("amount", "Enter an amount");
    const normalized = { ...input, name, owner, bankName: input.bankName.trim() };
    if (this.input && JSON.stringify(this.input) !== JSON.stringify(normalized))
      throw new AppError("setup", "Finish the previous setup with its original amounts first");
    const orgs = this.runtime.workspace$.getSnapshot().orgs;
    if (!orgs) throw new AppError("auth", "Sign in first");
    if (this.attempt && this.attempt.name !== name)
      throw new AppError("name", "Retry with the same business name first");
    if (!this.business) {
      const before = await orgs.list();
      const recovered = this.attempt && before.find(o => o.name === name && !this.attempt!.before.has(o.id));
      if (recovered) this.business = recovered.id;
      else {
        this.attempt ??= { name, before: new Set(before.map(o => o.id)) };
        this.input = normalized;
        this.save();
        try {
          this.business = await orgs.createOrganization(name, owner);
        } catch (error) {
          if (!appError(error).retryable) {
            this.attempt = undefined;
            this.input = undefined;
            this.storage?.removeItem(this.key);
            throw error;
          }
          const after = await orgs.list();
          const found = after.find(o => o.name === name && !this.attempt!.before.has(o.id));
          if (!found) throw error;
          this.business = found.id;
        }
      }
    }
    this.save();
    const book = await this.runtime.openBusiness(this.business);
    const accounts = [...book.getSnapshot()!.accounts.values()];
    const cash = accounts.find(a => a.code === 1000),
      bank = accounts.find(a => a.code === 1010);
    if (!cash || !bank) throw new AppError("account", "Your business accounts could not open. Try again");
    this.date ??= new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    this.save();
    if (input.bankName.trim() && !this.renamed) {
      await book.write("save_account", { id: bank.id, name: input.bankName.trim() });
      this.renamed = true;
      this.save();
    }
    if (input.cash)
      await book.post({
        id: this.cashId,
        kind: "opening",
        date: this.date,
        memo: "Opening cash",
        input: { account_id: cash.id, amount: input.cash },
      });
    if (input.bank)
      await book.post({
        id: this.bankId,
        kind: "opening",
        date: this.date,
        memo: "Opening bank balance",
        input: { account_id: bank.id, amount: input.bank },
      });
    this.storage?.removeItem(this.key);
  }
}
