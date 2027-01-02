import type { Entry } from "../../engine/types";
import { JournalDrawer } from "./JournalDrawer";
import { StockDrawer } from "./StockDrawer";
import type { OutboxItem } from "../../data/types";
export default function BookEntryEditor({
  entry,
  rejected,
  onClose,
}: {
  entry?: Entry;
  rejected?: OutboxItem;
  onClose: () => void;
}) {
  return !entry || entry.kind === "journal" ? (
    <JournalDrawer entry={entry} rejected={rejected} onClose={onClose} />
  ) : (
    <StockDrawer itemId={entry.item_ids[0]!} entry={entry} onClose={onClose} />
  );
}
