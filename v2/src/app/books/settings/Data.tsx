import { useBook, useWorkspace } from "../../../data/hooks";
import { Button } from "../../../ui/Button";
import { download, transactionsCsv } from "../../daily/export";
import { backupName, businessBackup, downloadBackup } from "../backup";

/** A copy of the books to keep: everything synced, or the journal as CSV. */
export function Data() {
  const book = useBook(b => b)!,
    { store } = useWorkspace();
  return (
    <div className="stack">
      <p className="meta">Your copy of this business's synced records. Pending entries are not included.</p>
      <Button
        variant="primary"
        onClick={() => {
          if (store)
            downloadBackup(
              backupName(book.organization.name, book.today),
              businessBackup(store.getSnapshot()),
            );
        }}
      >
        Download backup
      </Button>
      <Button
        onClick={() =>
          download(
            "journal.csv",
            transactionsCsv(
              book,
              [...book.entries.values()].filter(e => !e.deleted_at),
            ),
          )
        }
      >
        Export journal (CSV)
      </Button>
    </div>
  );
}
