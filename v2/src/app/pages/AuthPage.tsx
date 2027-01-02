import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useRuntime, useSelected } from "../../data/hooks";
import { appError } from "../../data/supabase";
import { sessionEnded } from "../../data/auth";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AuthFrame } from "../AuthFrame";
import { authMessage } from "../auth-errors";
import { Link, useRoute, useRouter } from "../navigation";
import { safeNext } from "../router";
const titles: Record<string, string> = {
  "/sign-in": "Sign in",
  "/sign-up": "Create account",
  "/verify": "Verify email",
  "/mfa": "Two-step verification",
  "/forgot": "Forgot password",
  "/reset": "Reset password",
};
/** The address being verified survives a reload of this tab (sessionStorage is per tab and is
    cleared when the tab closes); a new tab or device asks for it again. */
const PENDING_EMAIL = "shop-pro-pending-email";
const pending = {
  name: "",
  get email() {
    try {
      return sessionStorage.getItem(PENDING_EMAIL) ?? "";
    } catch {
      return "";
    }
  },
  set email(value: string) {
    try {
      if (value) sessionStorage.setItem(PENDING_EMAIL, value);
      else sessionStorage.removeItem(PENDING_EMAIL);
    } catch {
      /* storage blocked: ask again */
    }
  },
};
/** Email codes are 6 to 8 digits, set by the Auth provider (production sends 8); authenticator codes are always 6. */
const EMAIL_CODE = { min: 6, max: 8 };
function Password(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-field">
      <Input {...props} type={show ? "text" : "password"} />
      <Button
        variant="ghost"
        iconOnly
        aria-label={show ? "Hide password" : "Show password"}
        onClick={() => setShow(v => !v)}
        disabled={props.disabled}
      >
        {show ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  );
}
export default function AuthPage() {
  const { auth } = useRuntime(),
    router = useRouter(),
    route = useRoute(),
    mode = route.path;
  const state = useSelected(auth.state$, s => s);
  const [name, setName] = useState(pending.name),
    [email, setEmail] = useState(pending.email);
  const [password, setPassword] = useState(""),
    [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [cooldown, setCooldown] = useState(mode === "/verify" ? 60 : 0);
  const locked = useRef(false);
  // Opened fresh (reload, new tab, link): the address is not known, so the page asks for it again.
  const [askEmail] = useState(mode === "/verify" && !pending.email);
  const next = safeNext(new URLSearchParams(route.search).get("next"));
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  async function send(value = code) {
    if (locked.current) return;
    const nextErrors: Record<string, string> = {};
    if ((["/sign-in", "/sign-up", "/forgot"].includes(mode) || askEmail) && !/^\S+@\S+\.\S+$/.test(email))
      nextErrors.email = "Enter a valid email";
    if (mode === "/sign-up" && !name.trim()) nextErrors.name = "Enter your name";
    if (["/sign-up", "/reset"].includes(mode) && password.length < 8)
      nextErrors.password = "Use at least 8 characters";
    if (mode === "/sign-in" && !password) nextErrors.password = "Enter your password";
    if (mode === "/mfa" && value.length !== 6) nextErrors.code = "Enter the 6-digit code";
    if (mode === "/verify" && (value.length < EMAIL_CODE.min || value.length > EMAIL_CODE.max))
      nextErrors.code = "Enter the code from the email";
    setErrors(nextErrors);
    setExists(false);
    if (Object.keys(nextErrors).length) return;
    locked.current = true;
    setBusy(true);
    pending.email = email;
    pending.name = name;
    try {
      if (mode === "/sign-in") {
        await auth.signIn(email, password);
        router.navigate(next, true);
      } else if (mode === "/sign-up") {
        const data = await auth.signUp(email, password, name.trim());
        router.navigate(data.session ? "/setup" : "/verify", true);
      } else if (mode === "/verify") {
        const r = await auth.client.auth.verifyOtp({ email, token: value, type: "signup" });
        if (r.error) throw r.error;
        pending.email = "";
        await auth.refresh();
        router.navigate("/setup", true);
      } else if (mode === "/mfa") {
        const r = await auth.client.auth.mfa.listFactors();
        if (r.error) throw r.error;
        const factor = r.data.totp.find(f => f.status === "verified");
        if (!factor) throw { code: "mfa_verification_failed" };
        await auth.verifyTotp(factor.id, value);
        router.navigate(next, true);
      } else if (mode === "/forgot") {
        const r = await auth.client.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset`,
        });
        // Account existence is deliberately indistinguishable, but network errors remain actionable.
        if (r.error && appError(r.error).retryable) throw r.error;
        setSent(true);
      } else if (mode === "/reset") {
        const r = await auth.client.auth.updateUser({ password });
        if (r.error) throw r.error;
        router.navigate("/overview", true);
      }
    } catch (error) {
      const e = error as { code?: string };
      if (e.code === "email_not_confirmed") {
        router.navigate("/verify");
        return;
      }
      const field = ["/verify", "/mfa"].includes(mode)
        ? "code"
        : e.code === "user_already_exists"
          ? "email"
          : ["/sign-in", "/sign-up", "/reset"].includes(mode)
            ? "password"
            : "email";
      setErrors({ [field]: authMessage(error, field === "code") });
      setExists(e.code === "user_already_exists");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function resend() {
    if (cooldown || locked.current) return;
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setErrors({ email: "Enter a valid email" });
      return;
    }
    locked.current = true;
    setBusy(true);
    pending.email = email;
    try {
      const r = await auth.client.auth.resend({ type: "signup", email });
      if (r.error) throw r.error;
      setCooldown(60);
      setErrors({});
    } catch (error) {
      setErrors({ code: authMessage(error) });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };
  const codePage = mode === "/verify" || mode === "/mfa";
  const codeMax = mode === "/verify" ? EMAIL_CODE.max : 6,
    codeReady = mode === "/verify" ? code.length >= EMAIL_CODE.min : code.length === 6;
  return (
    <AuthFrame title={titles[mode] ?? "Sign in"}>
      {mode === "/sign-in" && state.ended && (
        <p className="auth-notice" role="status">
          {sessionEnded}
        </p>
      )}
      {mode === "/sign-in" && !state.ended && (
        <p className="auth-description">Sign in to open your shop’s books on this device.</p>
      )}
      {mode === "/sign-up" && (
        <p className="auth-description">Free to use. Set up your shop in about a minute.</p>
      )}
      {mode === "/forgot" && !sent && (
        <p className="auth-description">
          Enter your email and we will send you a link to choose a new password.
        </p>
      )}
      {mode === "/mfa" && (
        <p className="auth-description">Enter the 6-digit code from your authenticator app</p>
      )}
      {mode === "/verify" && (
        <p className="auth-description">
          {askEmail ? (
            "Enter your email and the code we sent to it"
          ) : (
            <>
              Code sent to <strong>{email}</strong>
            </>
          )}
        </p>
      )}
      {mode === "/forgot" && sent ? (
        <p className="auth-description" role="status">
          If an account exists, we sent a reset link to {email}
        </p>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          {mode === "/sign-up" && (
            <Field label="Name" error={errors.name}>
              <Input
                name="name"
                aria-required="true"
                autoComplete="name"
                value={name}
                onChange={e => setName(e.target.value)}
                disabled={busy}
              />
            </Field>
          )}
          {((!codePage && mode !== "/reset") || askEmail) && (
            <Field label="Email" error={errors.email}>
              <Input
                name="email"
                aria-required="true"
                type="email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                disabled={busy}
              />
            </Field>
          )}
          {["/sign-in", "/sign-up", "/reset"].includes(mode) && (
            <Field
              label={mode === "/reset" ? "New password" : "Password"}
              error={errors.password}
              hint={mode === "/sign-in" ? undefined : "At least 8 characters"}
            >
              <Password
                name="password"
                aria-required="true"
                autoComplete={mode === "/sign-in" ? "current-password" : "new-password"}
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={busy}
              />
            </Field>
          )}
          {mode === "/sign-in" && (
            <Link className="forgot-link" href="/forgot">
              Forgot password?
            </Link>
          )}
          {codePage && (
            <Field label={mode === "/mfa" ? "6-digit code" : "Code from the email"} error={errors.code}>
              <Input
                name="code"
                aria-required="true"
                className="code-input number"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={codeMax}
                value={code}
                onChange={e => {
                  const value = e.target.value.replace(/\D/g, "").slice(0, codeMax);
                  setCode(value);
                  if (value.length === codeMax) void send(value);
                }}
                disabled={busy}
              />
            </Field>
          )}
          <Button type="submit" variant="primary" loading={busy} disabled={codePage && !codeReady}>
            {mode === "/sign-up"
              ? "Create account"
              : mode === "/forgot"
                ? "Send reset link"
                : mode === "/reset"
                  ? "Save password"
                  : codePage
                    ? "Verify"
                    : "Sign in"}
          </Button>
        </form>
      )}
      <div className="auth-links">
        {mode === "/sign-in" && (
          <span className="meta">
            New to Shop Pro? <Link href="/sign-up">Create account</Link>
          </span>
        )}
        {(mode === "/sign-up" || mode === "/forgot" || exists) && (
          <span className="meta">
            {mode === "/forgot" ? "Remembered it?" : "Already have an account?"}{" "}
            <Link href="/sign-in">Sign in</Link>
          </span>
        )}
        {mode === "/verify" && (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={cooldown > 0 || busy}
              onClick={() => {
                void resend();
              }}
            >
              {cooldown ? `Resend in ${cooldown} s` : "Resend"}
            </Button>
            <Link href="/sign-up">Change email</Link>
          </>
        )}
        {mode === "/mfa" && (
          <Button
            variant="ghost"
            onClick={() => {
              void auth.signOut();
            }}
          >
            Sign out
          </Button>
        )}
      </div>
    </AuthFrame>
  );
}
