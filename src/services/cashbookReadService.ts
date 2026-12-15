import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../lib/security";
import { cashbookRpc } from "./cashbookRpc";
import { requireAuthoritativeCloudRead } from "./ledgerReadPolicy";
import type { Transaction } from "../types/ledger";

export interface CashbookReadScope {
  startDate?: string;
  endDate?: string;
  type?: string;
  categoryId?: string;
  accountId?: string;
  status?: Transaction["status"] | "all";
  searchQuery?: string;
}

export interface CashbookCursor { time: string; id: string }
interface Freshness { organizationId: string; revision: string; asOf: string }
interface Page extends Freshness { records: Transaction[]; next: CashbookCursor | null }

const changed = () => new Error("Cash Book changed while loading. Refresh and try again.");
export const MAX_DETAILED_ROWS = 100_000;

export async function verifyCashbookRevision(revision: string) {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "Cash Book history");
  const { data, error } = await cashbookRpc("cashbook_read_revision", undefined);
  if (error || data?.revision !== revision || data.organizationId !== principal?.organizationId || !isCurrentSecurityPrincipal(principal)) {
    throw changed();
  }
}

export async function readCashbookRows(scope: CashbookReadScope, initialRevision?: string): Promise<Transaction[]> {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "Cash Book history");
  const rows: Transaction[] = [];
  const ids = new Set<string>();
  let cursor: CashbookCursor | null = null;
  let revision = initialRevision;
  do {
    const { data, error } = await cashbookRpc("cashbook_read_page", {
      p_filters: scope, p_revision: revision ?? null, p_cursor: cursor,
    });
    if (error?.code === "PT409") throw changed();
    const page = data as Page | null;
    if (error || !page || !isCurrentSecurityPrincipal(principal) || page.organizationId !== principal?.organizationId ||
        typeof page.revision !== "string" || (revision !== undefined && page.revision !== revision) ||
        !Array.isArray(page.records) || (page.next !== null && (!page.next?.id || !page.next?.time || !page.records.length))) {
      throw new Error("Shop Pro could not verify complete Cash Book history.", { cause: error });
    }
    if (rows.length + page.records.length > MAX_DETAILED_ROWS) throw new Error("The register exceeds 100,000 entries. Select a smaller date range.");
    for (const row of page.records) {
      if (!row.id || ids.has(row.id) || row.organization_id !== page.organizationId || !Number.isSafeInteger(row.amount_paisa)) throw changed();
      ids.add(row.id);
      rows.push(row);
    }
    revision = page.revision;
    cursor = page.next;
  } while (cursor);
  await verifyCashbookRevision(revision);
  return rows;
}

export async function readCashbookReport(scope: CashbookReadScope, grouping: string, previous: CashbookReadScope | null) {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "reports");
  const { data, error } = await cashbookRpc("cashbook_read_report", {
    p_filters: scope, p_group: grouping, p_previous: previous,
  });
  if (error || !data || !isCurrentSecurityPrincipal(principal) || data.organizationId !== principal?.organizationId ||
      typeof data.revision !== "string" || typeof data.asOf !== "string" || Boolean(data.comparison) !== Boolean(previous)) {
    throw new Error("Shop Pro could not verify the report.", { cause: error });
  }
  return data;
}
