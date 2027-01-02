import { useEffect, useState } from "react";
import { useWorkspace } from "../data/hooks";
import type { LocalStore } from "../data/store";
import { oldestWaiting, waitingMessage } from "./waiting";
/** Shown above every page when unsent work has been on this device for hours. */
export function WaitingNotice() {
  const { store } = useWorkspace();
  return store ? <Notice store={store} /> : null;
}
function Notice({ store }: { store: LocalStore }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const check = () => {
      const now = Date.now(),
        waiting = oldestWaiting(store.getSnapshot().outbox, now);
      setText(waiting ? waitingMessage(waiting, now) : "");
    };
    check();
    const stop = store.subscribe(check),
      timer = setInterval(check, 60_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [store]);
  return text ? (
    <p className="waiting-notice" role="status">
      {text}
    </p>
  ) : null;
}
/** Ask the browser not to clear this site's data when space runs low: unsent entries live only here.
 *  Browsers decide by themselves; a refusal changes nothing, so the answer is not shown. */
export async function keepLocalData() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted()))
      await navigator.storage.persist();
  } catch {
    /* Not supported here. */
  }
}
