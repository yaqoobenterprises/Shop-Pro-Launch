import { useSyncExternalStore, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Sheet, SheetTrigger, SheetContent, SheetTitle, SheetDescription, SheetClose } from '../ui/sheet';

const query = '(max-width: 767px)';
const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(query);
  media?.addEventListener('change', notify);
  return () => media?.removeEventListener('change', notify);
};
const snapshot = () => window.matchMedia?.(query).matches ?? false;

/** One set of filters; the phone sheet preserves values and returns focus. */
export function TransactionFilters({ open, onOpenChange, count, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; count: number; children: ReactNode;
}) {
  const mobile = useSyncExternalStore(subscribe, snapshot, () => false);
  const trigger = <button type="button" className="transactions-filter-toggle button button-secondary"
    aria-label={`Filters${count ? ` (${count} active)` : ''}`} aria-expanded={open} aria-controls="entries-filter-options"
    onClick={mobile ? undefined : () => onOpenChange(!open)}>
    <SlidersHorizontal size={18} aria-hidden="true" /><span>Filters{count > 0 ? ` (${count})` : ''}</span>
  </button>;
  if (!mobile) return <>{trigger}<div id="entries-filter-options" className="transactions-filter-options" hidden={!open}>{children}</div></>;
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild>{trigger}</SheetTrigger>
    <SheetContent side="bottom" className="transactions-filter-sheet">
      <SheetTitle>Filter transactions</SheetTitle>
      <SheetDescription>Choose which entries to show.</SheetDescription>
      <div id="entries-filter-options" className="transactions-filter-options">{children}</div>
      <SheetClose asChild><button type="button" className="button button-primary">Show results</button></SheetClose>
    </SheetContent>
  </Sheet>;
}
