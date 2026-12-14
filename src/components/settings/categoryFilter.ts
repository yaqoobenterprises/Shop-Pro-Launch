import type { Category } from "../../types/ledger";

export type CategoryTab = "income" | "expense" | "archived";
export function filterSettingsCategories(categories: readonly Category[], tab: CategoryTab, query: string, editingId: string | null) {
  return categories.filter(cat =>
    cat.id === editingId || ((tab === "archived" ? !cat.is_active : cat.is_active && cat.kind === tab)
      && cat.name.toLowerCase().includes(query.trim().toLowerCase()))
  ).sort((a,b) => a.name.localeCompare(b.name));
}
