import { ArrowDownLeft, ArrowUpRight, Box, ChevronRight, HandCoins, Receipt } from 'lucide-react';
import { useApp, type AppView } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { canManageInventory } from '../../lib/permissions';
import { inventoryEnabled } from '../../config/inventory';
import { Modal } from '../common/Modal';

export function NewEntryMenu() {
  const { user, isDemoMode } = useAuth();
  const { entryChooserOpen, setEntryChooserOpen, setCurrentView, startNewEntry, setInventoryEntryKind } = useApp();
  const allowed = inventoryEnabled && !isDemoMode && canManageInventory(user?.role);
  const open = (view: AppView) => { setEntryChooserOpen(false); setCurrentView(view); };
  const inventory = (kind: 'sale' | 'purchase' | 'use') => { setInventoryEntryKind(kind); open('inventory'); };
  const choices = [
    ...(allowed ? [
      { label: 'Sale', icon: Receipt, select: () => inventory('sale') },
      { label: 'Stock purchase', icon: Box, select: () => inventory('purchase') },
    ] : []),
    { label: 'Expense', icon: ArrowUpRight, select: () => startNewEntry('expense') },
    { label: 'Other income', icon: ArrowDownLeft, select: () => startNewEntry('income') },
    ...(allowed ? [
      { label: 'Customer receipt', icon: HandCoins, select: () => open('customers') },
      { label: 'Supplier payment', icon: HandCoins, select: () => open('suppliers') },
      { label: 'Use stock', icon: Box, select: () => inventory('use') },
    ] : []),
  ];
  return <Modal isOpen={entryChooserOpen} onClose={() => setEntryChooserOpen(false)} title="New entry" maxWidth="md">
    <div className="sp-entry-choices">
      {choices.map(({ label, icon: Icon, select }) => <button key={label} type="button" onClick={select}>
        <Icon size={17} aria-hidden="true" /><span>{label}</span><ChevronRight size={16} aria-hidden="true" />
      </button>)}
    </div>
  </Modal>;
}

