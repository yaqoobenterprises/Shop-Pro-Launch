import { getSupabaseClient } from "../lib/supabase";
import type { CashbookRpcArguments } from "../types/cashbookRpc.generated";

export function cashbookRpc<Name extends keyof CashbookRpcArguments>(
  name: Name, args: CashbookRpcArguments[Name], client = getSupabaseClient(),
) {
  return client.rpc(name, args);
}
