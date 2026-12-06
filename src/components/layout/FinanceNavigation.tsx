import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useBusinessTab } from '../../hooks/useBusinessTab';
import { financeLinks } from './businessSections';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

export function FinanceNavigation({ group, collapsed = false, onNavigate }: { group: string; collapsed?: boolean; onNavigate?: () => void }) {
  const { booksActive, currentView, setCurrentView } = useApp();
  const { user, isDemoMode } = useAuth();
  const tab = useBusinessTab();
  if (isDemoMode) return null;
  return <>{financeLinks(user?.role, booksActive).filter(link => link.group === group && link.tab !== 'sale').map(({ tab: target, label, icon: Icon }) => <Tooltip key={target}><TooltipTrigger asChild><button type="button" title={label} aria-label={label} aria-current={currentView === 'books' && tab === target ? 'page' : undefined} onClick={() => { setCurrentView('books', target); onNavigate?.(); }}><Icon size={20} aria-hidden="true" />{!collapsed && <span>{label}</span>}</button></TooltipTrigger>{collapsed && <TooltipContent side="right">{label}</TooltipContent>}</Tooltip>)}</>;
}
