import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Search, RefreshCw, Users, ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useLedgerRefresh } from '../../hooks/useLedgerRefresh';
import { ledgerService } from '../../services/ledgerService';
import { readCustomers, formatCreditAmount } from '../../services/customerCreditService';
import { formatDisplayDate } from '../../lib/dates';
import type { CustomerList, CustomerScope } from '../../types/customerCredit';
import type { LedgerAccount } from '../../types/ledger';
import { WorkspacePageHeader } from '../layout/WorkspacePageHeader';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { CustomerCreditForm, type CreditForm } from './CustomerCreditForm';
import { CustomerCreditDetail } from './CustomerCreditDetail';
import { useCustomerPosting } from './useCustomerPosting';
import './customer-credit.css';

export function CustomerCreditView({ embedded = false, onLedger }: { embedded?: boolean; onLedger?: (number:string)=>void } = {}) {
  const { user,isDemoMode } = useAuth();
  if (isDemoMode || !user || !['OWNER','MANAGER'].includes(user.role)) return <div className="sp-workspace-page credit-workspace">
    <WorkspacePageHeader view={embedded ? "accounts" : "credit"} description="Customer balances, credit sales and payments." />
    <div className="credit-empty"><Users size={28} /><h2>{isDemoMode ? 'Customer credit is available when you sign in' : 'Owner or manager access required'}</h2>
      <p>Credit sales generate income when goods or services are supplied. Collections and advances are tracked separately.</p></div>
  </div>;
  return <CustomerCreditWorkspace key={`${user.id}:${user.organization_id}`} embedded={embedded} onLedger={onLedger} />;
}

function CustomerCreditWorkspace({ embedded, onLedger }: { embedded: boolean; onLedger?: (number:string)=>void }) {
  const { user,organization } = useAuth();
  const { showToast,creditCustomerId } = useApp();
  const [selected,setSelected] = useState<string | null>(creditCustomerId);
  const [form,setForm] = useState<CreditForm | null>(null);
  const [search,setSearch] = useState('');
  const [term,setTerm] = useState('');
  const [scope,setScope] = useState<CustomerScope>('all');
  const [state,setState] = useState<'active' | 'archived'>('active');
  const [list,setList] = useState<CustomerList>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [accounts,setAccounts] = useState<LedgerAccount[]>([]);
  const [accountError,setAccountError] = useState('');
  const [revision,setRevision] = useState(0);
  const request = useRef(0), accountRequest = useRef(0);
  const posting = useCustomerPosting(`shop-pro:customer-credit:${organization.id}:${user!.id}`,receipt=>{
    setForm(null); setSelected(receipt.customer.id); setRevision(value=>value+1);
    showToast('success','Customer account updated');
  });
  useEffect(()=>{ if (creditCustomerId) setSelected(creditCustomerId); },[creditCustomerId]);
  useEffect(()=>{ const timer=window.setTimeout(()=>setTerm(search.trim()),250); return ()=>window.clearTimeout(timer); },[search]);
  const load = useCallback(async (previous?:CustomerList) => {
    const epoch=++request.current;
    setLoading(true); setError('');
    try {
      const result=await readCustomers({ search:term,scope,state,...(previous?.cursor ? { after:previous.cursor,revision:previous.revision } : {}) });
      if (epoch===request.current) setList(previous ? { ...result,rows:[...previous.rows,...result.rows] } : result);
    } catch (failure) {
      if (epoch===request.current) setError(failure instanceof Error ? failure.message : 'Customers could not be loaded.');
    } finally { if (epoch===request.current) setLoading(false); }
  },[term,scope,state]);
  const loadAccounts = useCallback(async()=>{
    const epoch=++accountRequest.current;
    setAccountError('');
    try {
      const result=await ledgerService.getPaymentAccounts({ requireCloudSource:true });
      if (epoch===accountRequest.current) setAccounts(result);
    } catch { if (epoch===accountRequest.current) { setAccounts([]); setAccountError('Receiving accounts could not load.'); } }
  },[]);
  const cancelList=useCallback(()=>{ request.current++; },[]);
  const cancelAccounts=useCallback(()=>{ accountRequest.current++; },[]);
  useEffect(()=>{ setList(undefined); void load(); return cancelList; },[load,revision,cancelList]);
  useEffect(()=>{ void loadAccounts(); return cancelAccounts; },[loadAccounts,cancelAccounts]);
  const refresh=useCallback(async()=>{ await Promise.all([load(),loadAccounts()]); setRevision(value=>value+1); },[load,loadAccounts]);
  useLedgerRefresh(refresh,organization.id);
  const openForm=(next:CreditForm)=>{ posting.clearError(); setForm(next); };
  return <div className="sp-workspace-page credit-workspace">
    <WorkspacePageHeader view={embedded ? "accounts" : "credit"} description="Track what customers owe, collect payments and carry advances forward."
      actions={<><Button type="button" variant="secondary" disabled={loading} onClick={()=>void refresh()}><RefreshCw size={16} />Refresh</Button>
        <Button type="button" disabled={posting.busy || Boolean(posting.pending)} onClick={()=>openForm({ kind:'CREATE' })}><Plus size={16} />{embedded ? "Add receivable account" : "Add customer"}</Button></>} />
    <p className="credit-accounting-note">Credit sales count as income when recorded. Customer payments and advances change Cash/Bank balances without generating income again.</p>
    {!form && posting.error && <p className="credit-error" role="alert">{posting.error}</p>}
    {posting.pending && !form && <div className="credit-info" role="status"><span>A posting needs confirmation. Check its result before recording another entry.</span>
      <Button type="button" variant="secondary" isLoading={posting.busy} onClick={()=>void posting.submit()}>Check posting</Button></div>}
    {selected ? <CustomerCreditDetail key={selected} customerId={selected} revision={revision} busy={posting.busy || Boolean(posting.pending)}
      onBack={()=>setSelected(null)} onLedger={onLedger} onForm={openForm} onSubmit={request=>void posting.submit(request)} /> : <>
      <dl className="credit-metrics" aria-label="Customer credit totals">
        <div><dt>Total outstanding</dt><dd>{list ? formatCreditAmount(list.summary.dueMinor) : '—'}</dd></div>
        <div data-tone="warning"><dt>Overdue</dt><dd>{list ? formatCreditAmount(list.summary.overdueMinor) : '—'}</dd></div>
        <div><dt>Customer advances</dt><dd>{list ? formatCreditAmount(list.summary.advanceMinor) : '—'}</dd></div>
      </dl>
      <form className="credit-filters" onSubmit={event=>{ event.preventDefault(); if (term!==search.trim()) setTerm(search.trim()); else void load(); }}>
        <Input label="Search customers" placeholder="Search by name or phone" maxLength={100} leftIcon={<Search size={16} />} value={search} onChange={e=>setSearch(e.target.value)} />
        <label className="credit-field">Balance<Select aria-label="Balance filter" value={scope} onChange={e=>setScope(e.target.value as CustomerScope)}>
          <option value="all">All customers</option><option value="unpaid">Outstanding balance</option><option value="overdue">Overdue</option>
        </Select></label>
        <label className="credit-field">Status<Select aria-label="Customer status" value={state} onChange={e=>setState(e.target.value as typeof state)}>
          <option value="active">Active</option><option value="archived">Archived</option>
        </Select></label>
      </form>
      {error && <p className="credit-error" role="alert">{error} <button type="button" onClick={()=>void load()}>Retry customers</button></p>}
      <section className="credit-customer-list" aria-label="Customer accounts" aria-busy={loading}>
        {loading && !list ? <p className="credit-empty" role="status">Loading customers…</p>
          : list?.rows.length===0 ? <div className="credit-empty"><Users size={28} /><h2>{term || scope!=='all' ? 'No matching customers' : state==='archived' ? 'No archived customers' : 'Your customer accounts start here'}</h2>
            <p>{term || scope!=='all' ? 'Try another name, phone or balance filter.' : 'Add a customer, bring forward an opening balance, then record credit sales and payments.'}</p></div>
            : <ul>{list?.rows.map(customer=><li key={customer.id}><button type="button" className="credit-customer-row" onClick={()=>setSelected(customer.id)}>
              <span className="credit-customer-avatar" aria-hidden="true">{customer.name.trim().slice(0,1).toUpperCase()}</span>
              <span className="credit-customer-name"><strong>{customer.name}</strong><small>{customer.accountNumber}{customer.phone ? ` · ${customer.phone}` : ""}{customer.lastActivityDate ? ` · Last activity ${formatDisplayDate(customer.lastActivityDate)}` : ''}</small></span>
              <span className="credit-customer-balance"><strong>{formatCreditAmount(customer.dueMinor)}</strong><small>outstanding{customer.overdueMinor!=='0' ? ` · ${formatCreditAmount(customer.overdueMinor)} overdue` : ''}</small></span>
              {customer.advanceMinor!=='0' && <span className="credit-customer-advance"><strong>{formatCreditAmount(customer.advanceMinor)}</strong><small>advance</small></span>}
              <ChevronRight size={18} aria-hidden="true" />
            </button></li>)}</ul>}
      </section>
      {list?.hasMore && <div className="credit-pagination"><Button type="button" variant="secondary" disabled={loading || Boolean(error)} onClick={()=>void load(list)}>Load more customers</Button></div>}
    </>}
    {form && <CustomerCreditForm key={form.kind+('customer' in form ? form.customer.id : '')+('entry' in form ? form.entry.id : '')}
      form={form} accounts={accounts} accountError={accountError} onRetryAccounts={()=>void loadAccounts()} busy={posting.busy}
      unconfirmed={Boolean(posting.pending)} error={posting.error} onSubmit={request=>void posting.submit(request)} onClose={()=>setForm(null)} />}
  </div>;
}
