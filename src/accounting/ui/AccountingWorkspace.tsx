import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { AccountingWorkspaceProps } from './types';
import { AccountsView } from './AccountsView';
import { ContactsView } from './ContactsView';
import { JournalView } from './JournalView';
import { JournalForm } from './JournalForm';
import { Overview } from './Overview';
import { ReconcileView } from './ReconcileView';
import { ReportsView } from './ReportsView';
import { SettingsView } from './SettingsView';
import { Alert, Badge } from './common';
import { dateLabel, today } from './format';
import { ShopProMark } from './ShopProMark';
import './accounting.css';
import './reference.css';

type View = 'overview' | 'journal' | 'accounts' | 'contacts' | 'reports' | 'reconcile' | 'settings' | 'migration';

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'journal', label: 'Journal', icon: BookOpen },
  { id: 'accounts', label: 'Chart of Accounts', icon: ChartNoAxesCombined },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'reconcile', label: 'Reconcile', icon: ShieldCheck },
] as const;

export function AccountingWorkspace(props: AccountingWorkspaceProps) {
  const [view, setView] = useState<View>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<string>();
  const [entryOpen, setEntryOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const main = useRef<HTMLElement>(null);
  const resetMainScroll = useCallback(() => { if (main.current) main.current.scrollTop = 0; }, []);
  useLayoutEffect(resetMainScroll, [view, selectedAccount, resetMainScroll]);

  const navigate = (next: View) => {
    resetMainScroll();
    setView(next);
    setMobileOpen(false);
    setNotice('');
    if (next === 'accounts') setSelectedAccount(undefined);
  };

  const openAccount = (id: string) => {
    setSelectedAccount(id);
    setView('accounts');
  };

  const label = navigation.find((item) => item.id === view)?.label || 'Settings';
  const initial = props.userName
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="accounting-app">
      <a className="ac-skip" href="#accounting-main">
        Skip to main content
      </a>

      {mobileOpen && <button className="ac-nav-overlay" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}

      <aside className={`ac-sidebar${mobileOpen ? ' ac-sidebar-open' : ''}`}>
        <div className="ac-brand">
          <span className="ac-brand-symbol">
            <ShopProMark />
          </span>
          <div>
            <strong>
              Shop Pro
            </strong>
            <span>ACCOUNTING</span>
          </div>
          <button className="ac-icon-button ac-mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <div className="ac-business">
          <span className="ac-business-monogram">{props.businessName[0]?.toUpperCase() || 'B'}</span>
          <div>
            <strong title={props.businessName}>{props.businessName}</strong>
            <span>Sole proprietor · PKR</span>
          </div>
        </div>

        <nav aria-label="Accounting workspace">
          <div className="ac-nav-label">WORKSPACE</div>
          {navigation.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? 'ac-nav-item active' : 'ac-nav-item'}
              aria-current={view === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={17} strokeWidth={1.7} />
              <span>{item.label}</span>
              {view === item.id && <span className="ac-nav-active-dot" />}
            </button>
          ))}
        </nav>

        <div className="ac-sidebar-bottom">
          <button
            className={view === 'settings' || view === 'migration' ? 'ac-nav-item active' : 'ac-nav-item'}
            aria-current={view === 'settings' || view === 'migration' ? 'page' : undefined}
            onClick={() => navigate('settings')}
          >
            <Settings2 size={17} strokeWidth={1.7} />
            <span>Settings</span>
          </button>
          <div className="ac-sidebar-note">
            <ShieldCheck size={15} />
            <span>One book. Every entry accounted for.</span>
          </div>
          <div className="ac-user">
            <span className="ac-avatar">{initial || 'O'}</span>
            <div>
              <strong title={props.userName}>{props.userName}</strong>
              <span>Owner</span>
            </div>
            <button className="ac-icon-button" aria-label={props.mode === 'cloud' ? 'Sign out' : 'Leave local review'} onClick={props.onSignOut}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="ac-workspace">
        <header className="ac-topbar">
          <div className="ac-breadcrumb">
            <button
              className="ac-icon-button ac-mobile-menu"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={12} />
            <strong>{label}</strong>
          </div>
          <div className="ac-topbar-right">
            <span className="ac-today">{dateLabel(today())}</span>
            <Badge tone={props.mode === 'cloud' ? 'green' : 'amber'}>{props.mode === 'cloud' ? 'Cloud book' : 'Local review'}</Badge>
            {props.onRefresh && (
              <button
                className="ac-icon-button"
                disabled={refreshing}
                aria-label="Refresh book"
                onClick={async () => {
                  setRefreshing(true);
                  setRefreshError('');
                  try {
                    await props.onRefresh?.();
                  } catch (error) {
                    setRefreshError(error instanceof Error ? error.message : 'The book could not be refreshed.');
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                <RefreshCw size={15} className={refreshing ? 'ac-spinning' : ''} />
              </button>
            )}
          </div>
        </header>

        <main ref={main} id="accounting-main" className="ac-main" tabIndex={-1} aria-busy={props.loading}>
          {(props.error || refreshError) && <Alert tone="red">{props.error || refreshError}</Alert>}
          {notice && (
            <div className="ac-dismissible-notice">
              <Alert tone="green">{notice}</Alert>
              <button className="ac-icon-button" aria-label="Dismiss notification" onClick={() => setNotice('')}>
                <X size={14} />
              </button>
            </div>
          )}

          {props.loading ? (
            <div className="ac-loading" role="status">
              <RefreshCw size={20} className="ac-spinning" />
              <h1>Opening your book</h1>
              <p>Loading accounts and transaction history…</p>
            </div>
          ) : (
            <>
              {view === 'overview' && (
                <Overview
                  book={props.book}
                  businessName={props.businessName}
                  onPost={() => setEntryOpen(true)}
                  onImport={() => navigate('migration')}
                  onJournal={() => navigate('journal')}
                  onAccount={openAccount}
                  onContacts={() => navigate('contacts')}
                  onReconcile={() => navigate('reconcile')}
              sourceDrafts={props.sourceDrafts} onReviewSourceDrafts={() => navigate('migration')}
                />
              )}

              {view === 'journal' && (
                <JournalView
                  book={props.book}
                  onPost={() => setEntryOpen(true)}
                  onReverse={async (...args) => {
                    await props.onReverseJournal(...args);
                    setNotice('Reversal posted. The original entry remains in the journal.');
                  }}
                />
              )}

              {view === 'accounts' && (
                <AccountsView
                  book={props.book}
                  selectedId={selectedAccount}
                  onSelect={setSelectedAccount}
                  onSave={props.onSaveAccount}
                  onDelete={props.onDeleteAccount}
                />
              )}

              {view === 'contacts' && (
                <ContactsView
                  onNavigate={resetMainScroll}
                  book={props.book}
                  onSave={props.onSaveParty}
                  onDocument={props.onCreateDocument}
                  onAllocate={props.onAllocate}
                  onReverseAllocation={props.onReverseAllocation}
                />
              )}

              {view === 'reports' && <ReportsView book={props.book} businessName={props.businessName} />}

              {view === 'reconcile' && <ReconcileView book={props.book} reconciliations={props.reconciliations} onSave={props.onSaveReconciliation} />}

              {(view === 'settings' || view === 'migration') && (
                <SettingsView key={view} props={props} initialSection={view === 'migration' ? 'migration' : 'book'} />
              )}
            </>
          )}

          <footer className="ac-workspace-footer">
            <span>Shop Pro Accounting</span>
            <span>
              <CircleHelp size={12} />
              Amounts in PKR · Business dates in Asia/Karachi
            </span>
          </footer>
        </main>
      </div>
      {entryOpen && (
        <JournalForm
          accounts={props.book.accounts}
          lockDate={props.lockDate || props.book.lockDate}
          onSave={async (draft) => {
            await props.onPostJournal(draft);
            setNotice('Transaction posted to the journal.');
          }}
          onClose={() => setEntryOpen(false)}
        />
      )}
    </div>
  );
}
