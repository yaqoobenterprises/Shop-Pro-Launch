import { getSupabaseClient } from "../lib/supabase";
import type { CashbookRpcArguments } from "../types/cashbookRpc.generated";

const reads = new Set<keyof CashbookRpcArguments>([
  'cashbook_workspace', 'cashbook_read_revision', 'cashbook_read_page', 'cashbook_read_report', 'cashbook_account_statement',
  'cashbook_activity_page', 'cashbook_monthly_summary', 'customer_credit_read',
]);

export function cashbookRpc<Name extends keyof CashbookRpcArguments>(
  name: Name, args: CashbookRpcArguments[Name], client = getSupabaseClient(),
) {
  const request = client.rpc(name, args);
  // A timed-out write can already be committed. Leave write recovery/idempotency
  // with its caller; apply transport deadlines only to read-only procedures.
  return reads.has(name) && typeof request.abortSignal === 'function'
    ? request.abortSignal(AbortSignal.timeout(15_000)) : request;
}
