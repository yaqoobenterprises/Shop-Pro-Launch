import type { LocalState } from "../../data/types";
export function businessBackup(state: LocalState) {
  const org = state.meta.orgId;
  return {
    format: "shop-pro-synced-copy",
    version: 1,
    organization: state.organizations.find(o => o.id === org) ?? null,
    accounts: state.accounts.filter(r => r.org_id === org),
    people: state.people.filter(r => r.org_id === org),
    items: state.items.filter(r => r.org_id === org),
    bills: (state.bills ?? []).filter(r => r.org_id === org),
    entries: state.entries.flatMap(r =>
      r.server?.org_id === org
        ? [
            {
              ...r.server,
              lines: r.server.lines.filter(l => l.org_id === org && l.entry_id === r.server!.id),
            },
          ]
        : [],
    ),
  };
}
export function backupName(business: string, date: string) {
  return `shop-pro-${
    business
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "business"
  }-${date}.json`;
}
export function downloadBackup(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
