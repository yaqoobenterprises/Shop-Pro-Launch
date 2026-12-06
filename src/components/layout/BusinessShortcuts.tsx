import { Boxes, Users, Truck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useBusinessTab } from '../../hooks/useBusinessTab';
export const BUSINESS_RECORD_TABS = ['catalog', 'customers', 'suppliers'];
export function BusinessShortcuts({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { booksActive, currentView, setCurrentView } = useApp(), { user, isDemoMode } = useAuth(), tab = useBusinessTab();
  if (!booksActive || isDemoMode) return null;
  const manager = user?.role === 'OWNER' || user?.role === 'MANAGER';
  return <>{[{ tab: 'catalog', label: 'Inventory', Icon: Boxes, allowed: manager }, { tab: 'customers', label: 'Customers', Icon: Users, allowed: Boolean(user) }, { tab: 'suppliers', label: 'Suppliers', Icon: Truck, allowed: manager }].filter(item => item.allowed).map(({ tab: target, label, Icon }) => <button key={target} type="button" title={label} aria-label={label} aria-current={currentView === 'books' && tab === target ? 'page' : undefined} onClick={() => { setCurrentView('books', target); onNavigate?.(); }}><Icon size={20} aria-hidden="true" />{!collapsed && <span>{label}</span>}</button>)}</>;
}
