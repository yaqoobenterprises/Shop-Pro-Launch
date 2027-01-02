import { useState } from "react";
import { useBook, useSaveOrganization } from "../../../data/hooks";
import { Button } from "../../../ui/Button";
import { Field } from "../../../ui/Field";
import { Input } from "../../../ui/Input";
import { Select } from "../../../ui/Select";
import { toast } from "../../../ui/Toast";
import { useAction } from "./useAction";

/** The business's name, phone, address and the month its financial year starts. */
export function Business() {
  const business = useBook(b => b!.organization),
    save = useSaveOrganization(),
    a = useAction();
  const [name, setName] = useState(business.name),
    [phone, setPhone] = useState(business.phone ?? ""),
    [address, setAddress] = useState(business.address ?? ""),
    [fy, setFy] = useState(String(business.fy_start_month));
  return (
    <form
      className="stack"
      onSubmit={e => {
        e.preventDefault();
        void a.run(async () => {
          if (!name.trim()) throw new Error("Enter a business name");
          await save({ name: name.trim(), phone, address, fy_start_month: Number(fy) });
          toast("Business saved");
        });
      }}
    >
      {a.error && (
        <p role="alert" className="error">
          {a.error}
        </p>
      )}
      <Field label="Business name">
        <Input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
      </Field>
      <Field label="Business phone">
        <Input type="tel" value={phone} maxLength={30} onChange={e => setPhone(e.target.value)} />
      </Field>
      <Field label="Address">
        <Input value={address} maxLength={200} onChange={e => setAddress(e.target.value)} />
      </Field>
      <Field label="Financial year starts">
        <Select
          aria-label="Financial year start month"
          value={fy}
          onValueChange={setFy}
          options={Array.from({ length: 12 }, (_, n) => ({
            value: String(n + 1),
            label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
              new Date(Date.UTC(2026, n, 1)),
            ),
          }))}
        />
      </Field>
      <Button type="submit" variant="primary" loading={a.busy}>
        Save business
      </Button>
    </form>
  );
}
