import { useUsedPresets } from "../PersonAvatar";
import * as Tabs from "@radix-ui/react-tabs";
import { useEffect, useRef, useState } from "react";
import {
  useBook,
  useRuntime,
  useSession,
  useWorkspace,
  useSync,
  useSaveProfile,
  useSaveOrganization,
  useCloseBooks,
  useReopenBooks,
} from "../../data/hooks";
import { useTheme, type Theme } from "../../lib/useTheme";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { Select } from "../../ui/Select";
import { DateInput } from "../../ui/DateInput";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { toast } from "../../ui/Toast";
import { useRouter } from "../navigation";
import { authMessage } from "../auth-errors";
import { useQuery, dateLabel } from "./common";
import { defaultCloseDate } from "./close-date";
import { businessBackup, backupName, downloadBackup } from "./backup";
import { download, transactionsCsv } from "../daily/export";
import { PhotoButton, PhotoPicker } from "../PhotoPicker";
import {
  removePhoto,
  setProfilePhoto,
  uploadPhoto,
  useProfilePhotoPath,
  userPhotoPath,
} from "../../data/photos";
const tabs = ["profile", "business", "security", "books", "data", "appearance"] as const;
const label = (s: string) => s[0]!.toUpperCase() + s.slice(1);
export default function SettingsPage({ returnTo = "/overview" }: { returnTo?: string }) {
  const router = useRouter(),
    { params, set } = useQuery(),
    selected = params.get("tab") ?? "profile",
    tab = tabs.includes(selected as (typeof tabs)[number]) ? selected : "profile";
  return (
    <Dialog
      title="Settings"
      size="xl"
      open
      onOpenChange={open => {
        if (!open) router.navigate(returnTo, true);
      }}
    >
      <Tabs.Root value={tab} onValueChange={tab => set({ tab })} className="settings-layout">
        <Tabs.List aria-label="Settings sections" className="settings-tabs">
          {tabs.map(t => (
            <Tabs.Trigger key={t} value={t}>
              {label(t)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map(t => (
          <Tabs.Content key={t} value={t} className="settings-content">
            <h3>{label(t)}</h3>
            {t === "profile" ? (
              <Profile />
            ) : t === "business" ? (
              <Business />
            ) : t === "security" ? (
              <Security />
            ) : t === "books" ? (
              <Books />
            ) : t === "data" ? (
              <Data />
            ) : (
              <Appearance />
            )}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </Dialog>
  );
}
function useAction(authErrors = false) {
  const guard = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(authErrors ? authMessage(e) : e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
function Profile() {
  const session = useSession(),
    { store } = useWorkspace(),
    { auth } = useRuntime(),
    save = useSaveProfile(),
    a = useAction();
  const edited = useRef(false);
  const [photoOpen, setPhotoOpen] = useState(false),
    photoPath = useProfilePhotoPath(session?.user.id),
    used = useUsedPresets(photoPath);
  const [name, setName] = useState(() => {
    const pending = store
      ?.getSnapshot()
      .outbox.filter(i => i.fn === "save_profile" && i.status !== "rejected")
      .at(-1)?.args.p as { name?: string } | undefined;
    return pending?.name ?? String(session?.user.user_metadata.name ?? "");
  });
  useEffect(() => {
    let active = true;
    if (navigator.onLine && !store?.getSnapshot().outbox.some(i => i.fn === "save_profile")) {
      void (async () => {
        try {
          const r = await auth.client
            .from("profiles")
            .select("name")
            .eq("user_id", session!.user.id)
            .maybeSingle();
          if (active && !edited.current && r.data?.name) setName(r.data.name);
        } catch {
          /* Cached or queued profile remains available offline. */
        }
      })();
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the saved name is asked for once, when the section opens
  }, []);
  return (
    <form
      className="stack"
      onSubmit={e => {
        e.preventDefault();
        void a.run(async () => {
          if (!name.trim()) throw new Error("Enter your name");
          await save({ name: name.trim() });
          toast("Profile saved");
        });
      }}
    >
      {a.error && (
        <p className="error" role="alert">
          {a.error}
        </p>
      )}
      <div className="row">
        <PhotoButton
          name={name || "You"}
          path={photoPath}
          label="Change your photo"
          onClick={() => setPhotoOpen(true)}
        />
        <div>
          <strong>Your photo</strong>
          <p className="meta">Shown next to your name in Shop Pro.</p>
        </div>
      </div>
      <PhotoPicker
        open={photoOpen}
        onOpenChange={setPhotoOpen}
        title="Your photo"
        name={name || "You"}
        path={photoPath}
        used={used}
        onSave={async photo => {
          const user = session!.user.id,
            previous = photoPath,
            path = typeof photo === "string" ? photo : photo ? userPhotoPath(user) : null;
          if (photo instanceof Blob && path) await uploadPhoto(path, photo);
          await save({
            name: name.trim() || String(session?.user.user_metadata.name ?? "") || "Owner",
            photo_path: path,
          });
          setProfilePhoto(user, path);
          void removePhoto(previous);
          toast(typeof photo === "string" ? "Avatar saved" : photo ? "Photo saved" : "Photo removed");
        }}
      />
      <Field label="Your name">
        <Input
          value={name}
          maxLength={60}
          onChange={e => {
            edited.current = true;
            setName(e.target.value);
          }}
        />
      </Field>
      <Field label="Email">
        <Input value={session?.user.email ?? ""} readOnly type="email" />
      </Field>
      <Button type="submit" variant="primary" loading={a.busy}>
        Save profile
      </Button>
    </form>
  );
}
function Business() {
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
function Security() {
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
function Books() {
  const business = useBook(b => b!.organization),
    today = useBook(b => b!.today),
    sync = useSync(),
    { book: writes } = useWorkspace(),
    close = useCloseBooks(),
    reopen = useReopenBooks(),
    a = useAction();
  const [date, setDate] = useState(() => defaultCloseDate(today, business.lock_date)),
    [confirm, setConfirm] = useState<"close" | "reopen" | null>(null);
  const offline = sync.state === "offline" || !navigator.onLine;
  return (
    <div className="stack">
      <p>{business.lock_date ? `Books closed through ${dateLabel(business.lock_date)}` : "Books are open"}</p>
      {a.error && (
        <p className="error" role="alert">
          {a.error}
        </p>
      )}
      <p className="meta">
        Closing stops anyone adding or changing entries on or before the date you choose. Do it when a month
        is finished and checked. You can reopen the books later.
      </p>
      <DateInput label="Close through" value={date} onValueChange={setDate} />
      {offline && <p role="status">Connect to the internet to close or reopen the books</p>}
      <div className="row">
        <Button variant="primary" disabled={offline || a.busy} onClick={() => setConfirm("close")}>
          Close books
        </Button>
        {business.lock_date && (
          <Button disabled={offline || a.busy} onClick={() => setConfirm("reopen")}>
            Reopen
          </Button>
        )}
      </div>
      {confirm && (
        <Dialog
          title={
            confirm === "close"
              ? `Close the books through ${dateLabel(date)}? Entries on or before this date can't be added or changed.`
              : "Reopen the books?"
          }
          open
          onOpenChange={v => {
            if (!v && !a.busy) setConfirm(null);
          }}
          footer={
            <>
              <Button disabled={a.busy} onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={offline}
                loading={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    const closing = confirm === "close",
                      op = closing ? await close(date) : await reopen();
                    setConfirm(null);
                    const outcome = await writes?.outcome(op);
                    if (outcome === "done")
                      toast(closing ? `Books closed through ${dateLabel(date)}` : "Books reopened");
                    else if (outcome === "waiting")
                      toast(
                        closing
                          ? "Not closed yet. The server has not confirmed it"
                          : "Not reopened yet. The server has not confirmed it",
                      );
                  })
                }
              >
                Confirm
              </Button>
            </>
          }
        >
          {a.error && (
            <p className="error" role="alert">
              {a.error}
            </p>
          )}
          {confirm === "close" && sync.pending + sync.rejected > 0 && (
            <p className="tone-warn">
              {sync.pending + sync.rejected === 1
                ? "1 change on this device has"
                : `${sync.pending + sync.rejected} changes on this device have`}{" "}
              not reached the server. If {sync.pending + sync.rejected === 1 ? "it is" : "any is"} dated on or
              before {dateLabel(date)}, it will be refused after closing.
            </p>
          )}
          {confirm === "close" && <p className="meta">Check that your other devices say Synced first.</p>}
          {confirm === "close" && date >= today && (
            <p className="tone-warn">
              This closes today as well. You won't be able to add any more entries today.
            </p>
          )}
        </Dialog>
      )}
    </div>
  );
}
function Data() {
  const book = useBook(b => b)!,
    { store } = useWorkspace();
  return (
    <div className="stack">
      <p className="meta">Your copy of this business's synced records. Pending entries are not included.</p>
      <Button
        variant="primary"
        onClick={() => {
          if (store)
            downloadBackup(
              backupName(book.organization.name, book.today),
              businessBackup(store.getSnapshot()),
            );
        }}
      >
        Download backup
      </Button>
      <Button
        onClick={() =>
          download(
            "journal.csv",
            transactionsCsv(
              book,
              [...book.entries.values()].filter(e => !e.deleted_at),
            ),
          )
        }
      >
        Export journal (CSV)
      </Button>
    </div>
  );
}
function Appearance() {
  const { theme, setTheme } = useTheme();
  return (
    <Segmented
      label="Theme"
      value={theme}
      onValueChange={setTheme}
      options={["light", "dark", "system"].map(value => ({ value: value as Theme, label: label(value) }))}
    />
  );
}
