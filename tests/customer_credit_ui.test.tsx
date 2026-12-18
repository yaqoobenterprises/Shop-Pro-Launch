import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerCreditView } from '../src/components/credit/CustomerCreditView';
import { CustomerCreditForm } from '../src/components/credit/CustomerCreditForm';
import { CustomerQuickEntry } from '../src/components/credit/CustomerQuickEntry';
import { TransactionDetailModal } from '../src/components/common/TransactionDetailModal';
import { CustomerCreditError, postCustomerCredit, readCustomers, readCustomer } from '../src/services/customerCreditService';
import { calculateReportTotals } from '../src/lib/reportAnalytics';
import { postedAccountChange } from '../src/lib/receiptPresentation';
import type { CreditCustomer } from '../src/types/customerCredit';
import type { LedgerAccount, Transaction } from '../src/types/ledger';

const context = vi.hoisted(()=>({ role:'OWNER',demo:false,toast:vi.fn() }));
vi.mock('../src/context/AuthContext',()=>({ useAuth:()=>({
  user:{ id:'owner',organization_id:'shop',role:context.role },organization:{ id:'shop' },isDemoMode:context.demo,
}) }));
vi.mock('../src/context/AppContext',()=>({ useApp:()=>({ creditCustomerId:null,showToast:context.toast }) }));
vi.mock('../src/hooks/useLedgerRefresh',()=>({ useLedgerRefresh:()=>{} }));
vi.mock('../src/hooks/useBusinessDate',()=>({ useBusinessDate:()=> '2026-12-16' }));
vi.mock('../src/services/ledgerService',()=>({ ledgerService:{ getPaymentAccounts:vi.fn(async()=>[account]) } }));
vi.mock('../src/services/customerCreditService',async original=>({
  ...await original<typeof import('../src/services/customerCreditService')>(),
  readCustomers:vi.fn(),readCustomer:vi.fn(),postCustomerCredit:vi.fn(),
}));
const customer:CreditCustomer = { id:'customer-ali',kind:'CUSTOMER',name:'Ali Traders',phone:'03001234567',notes:'',
  active:true,version:1,accountNumber:'1100-000001',dueMinor:'300000',advanceMinor:'0',overdueMinor:'100000' };
const account:LedgerAccount = { id:'cash',organization_id:'shop',name:'Counter cash',type:'CASH',balance_paisa:0,current_balance:0,
  opening_balance:0,is_active:true,is_default:true,created_at:'2026-01-01T00:00:00Z' };
const receipt = { organizationId:'shop',customer,documentId:'doc',paymentId:'payment',operation:'test-operation' };
const detail = { organizationId:'shop',revision:'1',contact:customer,history:[],hasMore:false,cursor:null,asOf:'2026-12-16T00:00:00Z' };
beforeEach(()=>{
  context.role='OWNER'; context.demo=false; context.toast.mockReset(); sessionStorage.clear();
  vi.mocked(readCustomers).mockResolvedValue({ organizationId:'shop',revision:'1',rows:[customer],hasMore:false,cursor:null,
    summary:{ contacts:'1',dueMinor:'300000',advanceMinor:'0',overdueMinor:'100000' },asOf:'2026-12-16T00:00:00Z' });
  vi.mocked(readCustomer).mockResolvedValue(detail);
  vi.mocked(postCustomerCredit).mockReset().mockResolvedValue(receipt);
});
afterEach(cleanup);

describe('English customer credit workspace',()=>{
  it('records a collection directly from customer quick entry without counting income again', async () => {
    const posted = vi.fn();
    render(<CustomerQuickEntry onClose={() => {}} onPosted={posted} />);
    await screen.findByRole('option', { name: /Ali Traders/ });
    fireEvent.change(screen.getByLabelText('Receivable account'), { target: { value: customer.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Receive payment' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Amount received'), { target: { value: '2000' } });
    expect(dialog.queryByText('Income generated')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Receive payment' }));
    await waitFor(() => expect(postCustomerCredit).toHaveBeenCalledWith(expect.any(String), {
      action: 'RECEIVE', data: expect.objectContaining({ customerId: customer.id, amountMinor: '200000', accountId: account.id }),
    }));
    await waitFor(() => expect(posted).toHaveBeenCalled());
  });

  it('records cash lent from quick entry using the paying account without income or expense', async () => {
    const posted=vi.fn();
    render(<CustomerQuickEntry onClose={()=>{}} onPosted={posted}/>);
    await screen.findByRole('option',{name:/Ali Traders/});
    fireEvent.change(screen.getByLabelText('Receivable account'),{target:{value:customer.id}});
    fireEvent.click(screen.getByRole('button',{name:'Cash lent'}));
    const dialog=within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Amount lent'),{target:{value:'1250'}});
    fireEvent.click(dialog.getByRole('combobox',{name:'Paying account'}));
    fireEvent.click(await screen.findByRole('option',{name:'Counter cash'}));
    expect(dialog.getByRole('combobox',{name:'Paying account'})).toHaveTextContent('Counter cash');
    expect(dialog.queryByText('Income generated')).toBeNull();
    expect(dialog.getByText('Cash/Bank decrease').nextElementSibling).toHaveTextContent('1,250');
    fireEvent.click(dialog.getByRole('button',{name:'Record cash lent'}));
    await waitFor(()=>expect(postCustomerCredit).toHaveBeenCalledWith(expect.any(String),{
      action:'LEND',data:expect.objectContaining({customerId:customer.id,amountMinor:'125000',accountId:account.id}),
    }));
    await waitFor(()=>expect(posted).toHaveBeenCalled());
  });

  it('opens a customer and submits a sale with independent income and cash amounts',async()=>{
    render(<CustomerCreditView />);
    fireEvent.click(await screen.findByRole('button',{ name:/Ali Traders/ }));
    fireEvent.click(await screen.findByRole('button',{ name:'New credit sale' }));
    const form=within(screen.getByRole('dialog'));
    fireEvent.change(form.getByLabelText('Sale total'),{ target:{ value:'5000' } });
    fireEvent.change(form.getByLabelText('Received now'),{ target:{ value:'2000' } });
    expect(form.getByText('Income generated').nextElementSibling).toHaveTextContent('5,000');
    expect(form.getByText('Cash/Bank increase').nextElementSibling).toHaveTextContent('2,000');
    expect(form.getByText('Outstanding after saving').nextElementSibling).toHaveTextContent('6,000');
    fireEvent.click(form.getByRole('button',{ name:'Save credit sale' }));
    await waitFor(()=>expect(postCustomerCredit).toHaveBeenCalledWith(expect.any(String),{
      action:'SALE',data:expect.objectContaining({ customerId:'customer-ali',amountMinor:'500000',paidMinor:'200000',accountId:'cash' }),
    }));
  });

  it('retains a lost-response posting across close and reload and retries the same reference',async()=>{
    vi.mocked(postCustomerCredit).mockRejectedValueOnce(new CustomerCreditError('Connection interrupted',true))
      .mockRejectedValueOnce(new CustomerCreditError('Reconnect to check this posting',false));
    const rendered=render(<CustomerCreditView />);
    fireEvent.click(await screen.findByRole('button',{ name:/Ali Traders/ }));
    fireEvent.click(await screen.findByRole('button',{ name:'Receive payment' }));
    const dialog=within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Amount received'),{ target:{ value:'4000' } });
    fireEvent.click(dialog.getByRole('button',{ name:'Receive payment' }));
    await screen.findByText('Connection interrupted');
    const attempt=vi.mocked(postCustomerCredit).mock.calls[0];
    expect(dialog.getByLabelText('Amount received')).toBeDisabled();
    fireEvent.click(dialog.getAllByRole('button',{ name:'Close',exact:true })[0]);
    rendered.unmount();
    render(<CustomerCreditView />);
    fireEvent.click(await screen.findByRole('button',{ name:'Check posting' }));
    await waitFor(()=>expect(postCustomerCredit).toHaveBeenCalledTimes(2));
    expect(vi.mocked(postCustomerCredit).mock.calls[1]).toEqual(attempt);
    await screen.findByText('Reconnect to check this posting');
    expect(sessionStorage.getItem('shop-pro:customer-credit:shop:owner')).not.toBeNull();
    fireEvent.click(screen.getByRole('button',{ name:'Check posting' }));
    await waitFor(()=>expect(postCustomerCredit).toHaveBeenCalledTimes(3));
    expect(vi.mocked(postCustomerCredit).mock.calls[2]).toEqual(attempt);
    await waitFor(()=>expect(sessionStorage.getItem('shop-pro:customer-credit:shop:owner')).toBeNull());
  });

  it('does not offer posting in the demo or to a cashier',()=>{
    context.demo=true;
    const rendered=render(<CustomerCreditView />);
    expect(screen.getByText('Customer credit is available when you sign in')).toBeInTheDocument();
    expect(screen.queryByRole('button',{ name:'Add customer' })).toBeNull();
    rendered.unmount(); context.demo=false; context.role='CASHIER';
    render(<CustomerCreditView />);
    expect(screen.getByText('Owner or manager access required')).toBeInTheDocument();
  });

  it('provides a named keyboard scrolling target for a nonempty customer statement',async()=>{
    vi.mocked(readCustomer).mockResolvedValue({ ...detail,history:[{
      id:'synthetic-sale',kind:'SALE',date:'2026-12-16',createdAt:'2026-12-16T00:00:00Z',
      amountMinor:'300000',remainingMinor:'300000',runningMinor:'300000',dueDate:null,
      reference:'Synthetic sale',note:'',accountName:null,voidedAt:null,voidReason:null,manageable:true,
    }] });
    render(<CustomerCreditView />);
    fireEvent.click(await screen.findByRole('button',{ name:/Ali Traders/ }));
    const history=await screen.findByRole('region',{ name:'Ali Traders account history' });
    expect(history).toHaveAttribute('tabindex','0');
    history.focus();
    expect(history).toHaveFocus();
    expect(within(history).getByRole('table')).toHaveAccessibleName('Ali Traders account history');
  });

  it('previews overpayments as advances without generating income',()=>{
    const onSubmit=vi.fn();
    render(<CustomerCreditForm form={{ kind:'RECEIVE',customer }} accounts={[account]} accountError="" onRetryAccounts={()=>{}}
      busy={false} unconfirmed={false} error="" onSubmit={onSubmit} onClose={()=>{}} />);
    fireEvent.change(screen.getByLabelText('Amount received'),{ target:{ value:'4000' } });
    expect(screen.getByText('Advance after saving').nextElementSibling).toHaveTextContent('1,000');
    expect(screen.getByText('Outstanding after saving').nextElementSibling).toHaveTextContent('0');
    expect(screen.queryByText('Income generated')).toBeNull();
    fireEvent.click(screen.getByRole('button',{ name:'Receive payment' }));
    expect(onSubmit).toHaveBeenCalledWith({ action:'RECEIVE',data:expect.objectContaining({ amountMinor:'400000',accountId:'cash' }) });
  });

  it('protects source entries from generic edits and keeps sale income independent of cash',()=>{
    const sale:Transaction = { id:'sale',organization_id:'shop',type:'income',source_kind:'credit_sale',customer_id:customer.id,
      amount_paisa:500000,category_id:null,account_id:'',business_date:'2026-12-16',device_entry_time:'2026-12-16T00:00:00Z',
      raw_text:'Credit sale · Ali Traders',status:'active',idempotency_key:'sale',created_by:'owner',created_by_name:'Owner',
      created_at:'2026-12-16T00:00:00Z',updated_at:'2026-12-16T00:00:00Z' };
    const payment:Transaction = { ...sale,id:'payment',type:'customer_receipt',source_kind:'customer_receipt',account_id:'cash',amount_paisa:200000 };
    expect(calculateReportTotals([sale,payment])).toMatchObject({ income_paisa:500000,customer_receipts_paisa:200000,credit_sales_paisa:500000 });
    expect(postedAccountChange(sale)).toBe(0);
    expect(postedAccountChange(payment)).toBe(200000);
    render(<TransactionDetailModal transaction={sale} isOpen onClose={()=>{}} canManage onEdit={vi.fn()} onVoid={vi.fn()} />);
    expect(screen.queryByRole('button',{ name:'Edit',exact:true })).toBeNull();
    expect(screen.queryByRole('button',{ name:'Void entry' })).toBeNull();
    expect(screen.getByText(/Manage corrections in Accounts/)).toBeInTheDocument();
  });
});
