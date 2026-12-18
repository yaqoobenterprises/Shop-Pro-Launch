/** Only these RPCs are reads. Never retry a financial write, even when it uses POST. */
const READ_RPCS = new Set([
  "cashbook_workspace", "cashbook_read_revision", "cashbook_read_page", "cashbook_read_report", "cashbook_account_statement",
  "cashbook_activity_page", "cashbook_monthly_summary", "customer_credit_read", "party_read",
]);
export const READ_DEADLINE_MS = 15_000;
export const READ_RETRY_MS = 500;

export function isTransientReadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const item = error as { status?: number; name?: string; message?: string; cause?: unknown };
  return !!(item.status && item.status >= 500 && item.status <= 599) ||
    item.name === "AuthRetryableFetchError" || item.name === "TimeoutError" ||
    /failed to fetch|fetch failed|networkerror|network request failed|load failed|cloud read temporarily unavailable|read deadline exceeded/i.test(item.message || "") ||
    (!!item.cause && isTransientReadError(item.cause));
}

/** One 15s budget includes body consumption and the single 500ms retry. */
export function createReadFetch(fetcher: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  return async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
    const read = (url.pathname.startsWith("/rest/v1/") &&
      (rpc ? READ_RPCS.has(rpc) && ["GET", "POST", "HEAD"].includes(method) : ["GET", "HEAD"].includes(method))) ||
      (method === "GET" && /^\/auth\/v1\/(user|factors)$/.test(url.pathname));
    if (!read) return fetcher(input, init);
    const controller = new AbortController();
    const callerSignal = init?.signal || (input instanceof Request ? input.signal : undefined);
    const abort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) abort();
    callerSignal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new DOMException("Read deadline exceeded", "TimeoutError")), READ_DEADLINE_MS);
    const signal = controller.signal;
    try {
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted();
        try {
          const response = await fetcher(input, { ...init, signal });
          // Finish reading before releasing the deadline, including slow response bodies.
          const body = await response.arrayBuffer();
          if ((response.status === 401 || response.status === 403) && url.pathname.startsWith("/rest/v1/")) {
            window.dispatchEvent(new Event("shop-pro:authorization-check"));
          }
          if (response.status >= 500 && response.status <= 599 && attempt === 1) throw new TypeError("Cloud read temporarily unavailable");
          if (response.status < 500 || response.status > 599 || attempt === 1) {
            return new Response([204, 205, 304].includes(response.status) || method === "HEAD" ? null : body, {
              status: response.status, statusText: response.statusText, headers: response.headers,
            });
          }
        } catch (error) {
          if (signal.aborted || attempt === 1 || !(error instanceof TypeError || isTransientReadError(error))) throw error;
        }
        await new Promise<void>((resolve, reject) => {
          const fail = () => { clearTimeout(timer); reject(signal.reason); };
          const timer = setTimeout(() => { signal.removeEventListener("abort", fail); resolve(); }, READ_RETRY_MS);
          signal.addEventListener("abort", fail, { once: true });
          if (signal.aborted) fail();
        });
      }
    } finally {
      clearTimeout(timeout);
      callerSignal?.removeEventListener("abort", abort);
    }
  };
}
