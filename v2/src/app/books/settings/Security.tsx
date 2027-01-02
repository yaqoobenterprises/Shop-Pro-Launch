import { useEffect, useState } from "react";
import { useRuntime } from "../../../data/hooks";
import { Button } from "../../../ui/Button";
import { Field } from "../../../ui/Field";
import { Input } from "../../../ui/Input";
import { toast } from "../../../ui/Toast";
import { useAction } from "./useAction";

/** Two-step verification and the password. */
export function Security() {
  const { auth } = useRuntime(),
    a = useAction(true);
  const [factors, setFactors] = useState<{ id: string; status: string }[]>([]),
    [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null),
    [code, setCode] = useState(""),
    [removing, setRemoving] = useState<string | null>(null),
    [current, setCurrent] = useState(""),
    [password, setPassword] = useState("");
  const reload = async () => {
    const r = await auth.client.auth.mfa.listFactors();
    if (r.error) throw r.error;
    setFactors(r.data.totp.filter(f => f.status === "verified"));
  };
  useEffect(() => {
    void a.run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, when the section opens; the buttons read it again
  }, []);
  return (
    <div className="stack">
      {a.error && (
        <p role="alert" className="error">
          {a.error}
        </p>
      )}
      <h4>Two-step verification</h4>
      {!enrol && !factors.length && (
        <Button
          disabled={a.busy}
          onClick={() =>
            void a.run(async () => {
              setEnrol(await auth.enrollTotp());
              setCode("");
            })
          }
        >
          Enable two-step verification
        </Button>
      )}
      {enrol && (
        <form
          className="stack"
          onSubmit={e => {
            e.preventDefault();
            void a.run(async () => {
              await auth.verifyTotp(enrol.id, code);
              setEnrol(null);
              setCode("");
              await reload();
              toast("Two-step verification enabled");
            });
          }}
        >
          <img
            className="totp-qr"
            src={
              enrol.qr.startsWith("data:")
                ? enrol.qr
                : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(enrol.qr)}`
            }
            alt="Authenticator QR code"
            width={160}
            height={160}
          />
          <Field label="Authenticator secret">
            <Input value={enrol.secret} readOnly />
          </Field>
          <Field label="Verification code">
            <Input
              value={code}
              onChange={e => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
            />
          </Field>
          <Button type="submit" variant="primary" loading={a.busy}>
            Verify code
          </Button>
        </form>
      )}
      {factors.map(f => (
        <div className="spread" key={f.id}>
          <span>Two-step verification is enabled</span>
          <Button
            disabled={a.busy}
            onClick={() => {
              setRemoving(f.id);
              setCode("");
            }}
          >
            Remove
          </Button>
        </div>
      ))}
      {removing && (
        <form
          className="stack"
          onSubmit={e => {
            e.preventDefault();
            void a.run(async () => {
              await auth.unenrollTotp(removing, code);
              setRemoving(null);
              setCode("");
              await reload();
              toast("Two-step verification removed");
            });
          }}
        >
          <Field label="Current verification code">
            <Input
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              onChange={e => setCode(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="danger" loading={a.busy}>
            Remove two-step verification
          </Button>
        </form>
      )}
      <h4>Change password</h4>
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          void a.run(async () => {
            await auth.changePassword(current, password);
            setCurrent("");
            setPassword("");
            toast("Password changed");
          });
        }}
      >
        <Field label="Current password">
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={e => setCurrent(e.target.value)}
          />
        </Field>
        <Field label="New password">
          <Input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" loading={a.busy}>
          Change password
        </Button>
      </form>
    </div>
  );
}
