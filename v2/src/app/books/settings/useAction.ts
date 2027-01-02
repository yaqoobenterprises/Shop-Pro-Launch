import { useRef, useState } from "react";
import { authMessage } from "../../auth-errors";

/** Runs one save at a time and keeps its error for the form to show. */
export function useAction(authErrors = false) {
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
