import { Dialog } from "../../ui/Dialog";

const shortcuts: [string, string][] = [
  ["N", "New entry"],
  ["Alt 1 to 4", "Quick entry: Sale, Expense, Payment in, Payment out"],
  ["Enter", "Quick entry: Post"],
  ["Ctrl K", "Search"],
  ["?", "Keyboard shortcuts"],
  ["Esc", "Close"],
  ["G then O", "Overview"],
  ["G then T", "Transactions"],
  ["G then P", "People"],
  ["G then L", "Ledger"],
  ["G then J", "Journal"],
  ["G then R", "Receivables"],
  ["G then A", "Chart of accounts"],
  ["G then B", "Balance sheet"],
];

/** The list of keyboard shortcuts, opened with "?". What they do is in `useShortcuts.ts`. */
export function ShortcutsDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog title="Keyboard shortcuts" open onOpenChange={onOpenChange}>
      <dl className="shortcut-list">
        {shortcuts.map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <kbd>{key}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
