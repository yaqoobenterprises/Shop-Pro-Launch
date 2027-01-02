import { useCallback, useEffect, useRef, useState } from "react";
import { useRuntime, useSession, useSync, useWorkspace } from "../../data/hooks";
import { deleteLocalStores, pendingLocalWork } from "../../data/store";
import { authMessage } from "../auth-errors";

/** Signing out, and removing the books from this computer. Both count the entries that have not been sent first:
 *  signing out then asks, and removing is refused until there are none. */
export function useSignOut() {
  const runtime = useRuntime(),
    session = useSession(),
    sync = useSync(),
    workspace = useWorkspace();
  const [out, setOut] = useState(false),
    [remove, setRemove] = useState(false),
    [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  const userId = session?.user.id;
  const pending = useCallback(async () => (userId ? pendingLocalWork(userId) : 0), [userId]);
  async function requestOut() {
    const n = await pending();
    setCount(n);
    if (n) setOut(true);
    else await finish(false);
  }
  async function requestRemove() {
    setCount(await pending());
    setError("");
    setRemove(true);
  }
  async function finish(removing: boolean) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const id = session?.user.id;
    try {
      if (removing) {
        const n = await pending();
        setCount(n);
        if (n) return;
      }
      await runtime.auth.signOut();
      if (removing && id) {
        await deleteLocalStores(id);
        localStorage.removeItem(`v2-setup:${id}`);
      }
      setOut(false);
      setRemove(false);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!out && !remove) return;
    let active = true;
    const update = () => {
      void pending().then(n => {
        if (active) setCount(n);
      });
    };
    update();
    const timer = setInterval(update, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [out, remove, pending, sync.pending, sync.rejected, workspace.store]);
  return { out, setOut, remove, setRemove, count, busy, error, requestOut, requestRemove, finish };
}
