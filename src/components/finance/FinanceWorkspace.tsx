import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { useBusinessTab } from '../../hooks/useBusinessTab';
import { financeLinks, financeNavigation, type FinanceTab } from '../layout/businessSections';
import './finance.css';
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
const Overview = lazy(() => import('./FinanceOverview').then(m => ({ default: m.FinanceOverview })));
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
  const tab = useBusinessTab() as FinanceTab;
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
  async function loadMore(collection: Collection) {
    setBusy(true); setError('');
    try {
      const page = await financeService.page<FinanceItem | FinanceParty | FinanceJob>(org, ['CUSTOMERS', 'SUPPLIERS'].includes(collection) ? 'PARTIES' : collection, { limit: 100, afterId: more[collection], supplier: collection === 'SUPPLIERS', includeInactive: manager });
      setData(current => collection === 'ITEMS' ? { ...current, items: [...current.items, ...page.rows as FinanceItem[]] } : collection === 'JOBS' ? { ...current, jobs: [...current.jobs, ...page.rows as FinanceJob[]] } : { ...current, parties: [...new Map((collection === 'PROVIDERS' ? [...page.rows as FinanceParty[], ...current.parties] : [...current.parties, ...page.rows as FinanceParty[]]).map(p => [p.id, p])).values()] });
      setMore(current => ({ ...current, [collection]: page.hasMore ? page.rows.at(-1)?.id : undefined }));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not load more records.'); } finally { setBusy(false); }
  }
  if (demo) return <section className="p-6"><h1 className="text-2xl font-semibold">Yaqoob Enterprises business books</h1><p className="mt-3">The demo shows the historical cashbook. Sign in to your invited shop account to use the new books.</p></section>;
  if (!status) return <section className="page-content"><h1>Opening your workspace</h1>{error ? <><p role="alert">The accounting workspace could not be verified. The server update and your shop access must be available.</p><p className="text-sm text-muted-foreground">{error}</p><Button variant="outline" onClick={() => setVersion(v => v + 1)}>Retry</Button></> : <p role="status">Checking your shop access…</p>}</section>;
  if (status.state === 'NOT_CONFIGURED' && !owner) return <p className="p-6">Ask the owner to prepare and verify the new business books.</p>;
  const allowed = financeLinks(status.role,status.state === 'ACTIVE').map(link=>link.tab).filter(value=>status.state !== 'NOT_CONFIGURED'||['setup','staff','accounts'].includes(value));
  const current = allowed.includes(tab) ? tab : status.state !== 'ACTIVE' && owner ? 'setup' : allowed[0];
  const page = financeNavigation.find(link=>link.tab === current)!;
  function content() {
    const common = { org, onPosted: changed };
    if (current === 'overview') return <Overview org={org} items={data.items} jobs={data.jobs} partial={Boolean(more.ITEMS||more.JOBS)} />;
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
  return <section className="page-content finance-page"><header className="page-title"><div><h1>{page.label}</h1><p className="sp-page-subtitle">{page.description}</p></div><span className="finance-shop-label">Yaqoob Enterprises · PKR</span></header>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{status.state !== 'ACTIVE'&&<p role="status" className="finance-setup-note">Setup in progress. Review your starting balances before activating the shop.</p>}{Object.entries(more).filter(([, cursor]) => cursor).map(([collection]) => <Button key={collection} size="sm" variant="outline" disabled={busy} onClick={() => void loadMore(collection as Collection)}>Load more {collection.toLowerCase()}</Button>)}<div className={`finance-content ${current === 'overview' ? '' : 'panel'}`}><Suspense fallback={<p role="status">Opening {page.label.toLowerCase()}…</p>}>{content()}</Suspense></div></section>;
}
