import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { SelectField } from './FinanceFields';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { WORKSPACE_NAVIGATION } from '../../lib/workspaceRouting';
import type { FinanceAccount, FinanceItem, FinanceJob, FinanceParty, FinanceStatus } from '../../types/finance';
const Trade = lazy(() => import('./FinanceTradeForm').then(m => ({ default: m.FinanceTradeForm })));
const Payment = lazy(() => import('./FinancePaymentForm').then(m => ({ default: m.FinancePaymentForm })));
const Money = lazy(() => import('./FinanceMoneyForm').then(m => ({ default: m.FinanceMoneyForm })));
const Documents = lazy(() => import('./FinanceDocuments').then(m => ({ default: m.FinanceDocuments })));
const Reports = lazy(() => import('./FinanceReports').then(m => ({ default: m.FinanceReports })));
const Opening = lazy(() => import('./FinanceOpening').then(m => ({ default: m.FinanceOpening })));
const Catalog = lazy(() => import('./FinanceRecords').then(m => ({ default: m.FinanceCatalog })));
const Parties = lazy(() => import('./FinanceRecords').then(m => ({ default: m.FinanceParties })));
const Jobs = lazy(() => import('./FinanceRecords').then(m => ({ default: m.FinanceJobs })));
const Statements = lazy(() => import('./FinanceStatements').then(m => ({ default: m.FinanceStatements })));
const Accounts = lazy(() => import('./FinanceAccounts').then(m => ({ default: m.FinanceAccounts })));
const Staff = lazy(() => import('./FinanceStaff').then(m => ({ default: m.FinanceStaff })));
const Drafts = lazy(() => import('./FinanceDrafts').then(m => ({ default: m.FinanceDrafts })));
const LABELS = { sale: 'New sale', agency: 'Ticket booking', jobs: 'Jobs', payment: 'Payments', customers: 'Customers', suppliers: 'Suppliers', purchase: 'Purchases', catalog: 'Catalog & stock', money: 'Money & checks', documents: 'Documents', reports: 'Reports', drafts: 'Device drafts', setup: 'Opening balances', staff: 'Team access', accounts: 'Payment accounts', statements: 'Statements' };
type Tab = keyof typeof LABELS;
type Collection = 'ITEMS' | 'CUSTOMERS' | 'SUPPLIERS' | 'PROVIDERS' | 'JOBS';
type Data = { accounts: FinanceAccount[]; items: FinanceItem[]; parties: FinanceParty[]; jobs: FinanceJob[] };
const EMPTY: Data = { accounts: [], items: [], parties: [], jobs: [] };
export function FinanceWorkspace() {
  const { user, organization, isDemoMode } = useAuth();
  return <FinanceWorkspaceForUser key={`${organization.id}:${user?.id}:${user?.role}`} org={organization.id} demo={isDemoMode} />;
}
function FinanceWorkspaceForUser({ org, demo }: { org: string; demo: boolean }) {
  const { newEntryRequestId, refreshData } = useApp();
  const [status, setStatus] = useState<FinanceStatus | null>(null), [data, setData] = useState<Data>(EMPTY);
  const [tab, setTab] = useState<Tab>(() => { const requested = new URLSearchParams(window.location.search).get('tab'); return requested && requested in LABELS ? requested as Tab : 'sale'; });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [version, setVersion] = useState(0);
  const [more, setMore] = useState<Partial<Record<Collection, string>>>({});
  const manager = status?.role === 'OWNER' || status?.role === 'MANAGER', owner = status?.role === 'OWNER';
  const changed = useCallback(() => { setVersion(v => v + 1); refreshData(); }, [refreshData]);
  useEffect(() => {
    let active = true; setError('');
    if (demo) return;
    void financeService.status(org).then(async state => {
      if (!active) return;
      if (state.state === 'NOT_CONFIGURED') { setStatus(state); return; }
      const [accounts, items, customers, suppliers, jobs] = await Promise.all([
        financeService.page<FinanceAccount>(org, 'ACCOUNTS'), financeService.page<FinanceItem>(org, 'ITEMS', { limit: 100, includeInactive: state.role !== 'CASHIER' }),
        financeService.page<FinanceParty>(org, 'PARTIES', { limit: 100, includeInactive: state.role !== 'CASHIER' }), state.role !== 'CASHIER' ? financeService.page<FinanceParty>(org, 'PARTIES', { limit: 100, supplier: true, includeInactive: true }) : financeService.page<FinanceParty>(org, 'PROVIDERS', { limit: 100 }),
        financeService.page<FinanceJob>(org, 'JOBS', { limit: 100 }),
      ]);
      if (active) {
        setStatus(state);
        setData({ accounts: accounts.rows, items: items.rows, parties: [...new Map([...(suppliers?.rows || []), ...customers.rows].map(p => [p.id, p])).values()], jobs: jobs.rows });
        const cursors: Partial<Record<Collection, string>> = {};
        for (const [key, page] of Object.entries({ ITEMS: items, CUSTOMERS: customers, ...(state.role === 'CASHIER' ? { PROVIDERS: suppliers } : { SUPPLIERS: suppliers }), JOBS: jobs })) if (page?.hasMore) cursors[key as Collection] = page.rows.at(-1)!.id;
        setMore(cursors);
      }
    }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [org, demo, version]);
  useEffect(() => { const handle = () => { const requested = new URLSearchParams(window.location.search).get('tab'); if (requested && requested in LABELS) setTab(requested as Tab); }; window.addEventListener('popstate', handle); window.addEventListener(WORKSPACE_NAVIGATION, handle); return () => { window.removeEventListener('popstate', handle); window.removeEventListener(WORKSPACE_NAVIGATION, handle); }; }, []);
  useEffect(() => { if (newEntryRequestId) setTab('sale'); }, [newEntryRequestId]);
  async function loadMore(collection: Collection) {
    setBusy(true); setError('');
    try {
      const page = await financeService.page<FinanceItem | FinanceParty | FinanceJob>(org, ['CUSTOMERS', 'SUPPLIERS'].includes(collection) ? 'PARTIES' : collection, { limit: 100, afterId: more[collection], supplier: collection === 'SUPPLIERS', includeInactive: manager });
      setData(current => collection === 'ITEMS' ? { ...current, items: [...current.items, ...page.rows as FinanceItem[]] } : collection === 'JOBS' ? { ...current, jobs: [...current.jobs, ...page.rows as FinanceJob[]] } : { ...current, parties: [...new Map((collection === 'PROVIDERS' ? [...page.rows as FinanceParty[], ...current.parties] : [...current.parties, ...page.rows as FinanceParty[]]).map(p => [p.id, p])).values()] });
      setMore(current => ({ ...current, [collection]: page.hasMore ? page.rows.at(-1)?.id : undefined }));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not load more records.'); } finally { setBusy(false); }
  }
  if (demo) return <section className="p-6"><h1 className="text-2xl font-semibold">Yaqoob Enterprises business books</h1><p className="mt-3">The demo shows the historical cashbook. Sign in to your invited shop account to use the new books.</p></section>;
  if (!status) return <section className="space-y-3 p-6"><h1 className="text-2xl font-semibold">Business books</h1>{error ? <><p role="alert">The accounting workspace could not be verified. The server update and your shop access must be available.</p><p className="text-sm text-muted-foreground">{error}</p><Button variant="outline" onClick={() => setVersion(v => v + 1)}>Retry</Button></> : <p role="status">Checking your shop access…</p>}</section>;
  if (status.state === 'NOT_CONFIGURED' && !owner) return <p className="p-6">Ask the owner to prepare and verify the new business books.</p>;
  const allowed = (Object.keys(LABELS) as Tab[]).filter(value => (!['suppliers', 'purchase', 'catalog', 'reports'].includes(value) || manager) && (!['setup', 'staff', 'accounts'].includes(value) || owner) && (status.state === 'ACTIVE' || (status.state === 'NOT_CONFIGURED' ? ['setup', 'staff', 'accounts'].includes(value) : ['setup', 'staff', 'accounts', 'catalog', 'customers', 'suppliers', 'drafts'].includes(value))));
  const current = allowed.includes(tab) ? tab : status.state !== 'ACTIVE' && owner ? 'setup' : allowed[0];
  function navigate(value: Tab) { setTab(value); const url = new URL(window.location.href); url.searchParams.set('view', 'books'); url.searchParams.set('tab', value); window.history.pushState({}, '', url); }
  function content() {
    const common = { org, onPosted: changed };
    if (current === 'statements') return <Statements org={org} accounts={data.accounts} parties={data.parties} manager={manager} onPosted={changed} />;
    if (current === 'accounts') return <Accounts org={org} accounts={data.accounts} onChanged={changed} />;
    if (current === 'staff') return <Staff org={org} />;
    if (current === 'setup') return <Opening org={org} status={status!} {...data} onChanged={changed} />;
    if (current === 'catalog') return <Catalog org={org} items={data.items} onChanged={changed} />;
    if (current === 'customers' || current === 'suppliers') return <Parties key={current} org={org} parties={data.parties} suppliers={current === 'suppliers'} manager={manager} onChanged={changed} />;
    if (current === 'jobs') return <Jobs org={org} parties={data.parties} jobs={data.jobs} onChanged={changed} />;
    if (current === 'payment') return <Payment {...common} {...data} manager={manager} />;
    if (current === 'money') return <Money {...common} {...data} owner={owner} manager={manager} />;
    if (current === 'documents') return <Documents {...common} accounts={data.accounts} owner={owner} manager={manager} />;
    if (current === 'reports') return <Reports {...common} owner={owner} />;
    if (current === 'drafts') return <Drafts {...common} {...data} />;
    return <Trade onPartyCreated={changed} key={`${current}:${newEntryRequestId}`} {...common} {...data} kind={current === 'purchase' ? 'PURCHASE' : current === 'agency' ? 'AGENCY' : 'SALE'} />;
  }
  return <section className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6"><header><p className="text-sm text-muted-foreground">Yaqoob Enterprises · PKR · Asia/Karachi</p><h1 className="mt-1 text-2xl font-semibold">Business books</h1><p className="mt-2 text-sm text-muted-foreground">{status.state === 'ACTIVE' ? `New books active from ${status.cutoverDate}. Historical cashbook records remain separate.` : 'Prepare your catalog and verify opening balances before activation.'}</p></header><nav aria-label="Business books sections"><div className="sm:hidden"><SelectField label="Business section" value={current} onChange={value => navigate(value as Tab)}>{allowed.map(value => <option key={value} value={value}>{LABELS[value]}</option>)}</SelectField></div><div className="hidden flex-wrap gap-2 sm:flex">{allowed.map(value => <Button key={value} variant={current === value ? 'default' : 'outline'} size="sm" aria-current={current === value ? 'page' : undefined} onClick={() => navigate(value)}>{LABELS[value]}</Button>)}</div></nav>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{Object.entries(more).filter(([, cursor]) => cursor).map(([collection]) => <Button key={collection} size="sm" variant="outline" disabled={busy} onClick={() => void loadMore(collection as Collection)}>Load more {collection.toLowerCase()}</Button>)}<Suspense fallback={<p role="status">Opening section…</p>}>{content()}</Suspense></section>;
}
