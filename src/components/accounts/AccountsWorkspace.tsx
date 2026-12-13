import { lazy, Suspense, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { canManageInventory } from '../../lib/permissions';
import { AccountsView } from './AccountsView';

const GeneralLedger = lazy(() => import('./GeneralLedger').then(module => ({ default: module.GeneralLedger })));

export function AccountsWorkspace() {
  const { setCurrentView } = useApp();
  const { user, organization, isDemoMode } = useAuth();
  const [open, setOpen] = useState<{ account?: { code: string; name: string } }>();
  const enabled = import.meta.env.VITE_ENABLE_GENERAL_LEDGER === 'true' && !isDemoMode && canManageInventory(user?.role);
  if (!enabled || !open) return <AccountsView onLedger={enabled ? () => setOpen({}) : undefined}
    onLedgerAccount={enabled ? account => setOpen({ account: { code: 'money:' + account.id, name: account.name } }) : undefined} />;
  return <Suspense fallback={<p role="status">Loading ledger…</p>}>
    <GeneralLedger key={organization.id} shop={organization.id} initialAccount={open.account} onSubsidiaries={customer => setCurrentView(customer ? 'customers' : 'suppliers')} onBack={() => setOpen(undefined)} />
  </Suspense>;
}

