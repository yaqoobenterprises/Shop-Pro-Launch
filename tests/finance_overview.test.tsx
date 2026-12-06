import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { FinanceOverview } from '../src/components/finance/FinanceOverview';
const mock=vi.hoisted(()=>({report:vi.fn()}));
vi.mock('../src/context/AppContext',()=>({useApp:()=>({setCurrentView:vi.fn()})}));
vi.mock('../src/services/financeService',()=>({financeService:{report:mock.report}}));
afterEach(()=>{cleanup();vi.resetAllMocks();});
it('uses exact current-book balances and net period revenue, keeping provider liabilities out of income',async()=>{
  mock.report.mockResolvedValue({from:'2026-12-01',to:'2026-12-06',profitMinor:'450',provisional:false,trialBalance:[{id:'cash',code:'1000',name:'Cash drawer',kind:'ASSET',payment:true,paymentKind:'CASH',balanceMinor:'1000000',movementMinor:'0'},{code:'1100',kind:'ASSET',balanceMinor:'120000',movementMinor:'10000'},{code:'2000',kind:'LIABILITY',balanceMinor:'-250000',movementMinor:'-20000'},{code:'2200',kind:'LIABILITY',balanceMinor:'-999999',movementMinor:'-999999'},{code:'4000',kind:'INCOME',balanceMinor:'-9007199254740991',movementMinor:'-9007199254740991'},{code:'4010',kind:'INCOME',balanceMinor:'-500',movementMinor:'-500'}]});
  render(<FinanceOverview org="shop-a" items={[]} jobs={[]} partial={false}/>);
  const revenue=await screen.findByText('Revenue this month');
  expect(within(revenue.closest('article')!).getByText('Rs 90,071,992,547,414.91')).toBeVisible();
  expect(within(screen.getByText('Customer dues').closest('article')!).getByText('Rs 1,200.00')).toBeVisible();
  expect(within(screen.getByText('Supplier dues').closest('article')!).getByText('Rs 2,500.00')).toBeVisible();
  expect(screen.getByText('Cash drawer')).toBeVisible();
  expect(screen.getByText('Rs 10,000.00')).toBeVisible();
});
it('shows a verification error instead of invented zero totals when the report fails',async()=>{
  mock.report.mockRejectedValue(new Error('Session expired'));
  render(<FinanceOverview org="shop-b" items={[]} jobs={[]} partial={false}/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Session expired');
  expect(screen.queryByText('Rs 0.00')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Retry overview'})).toBeVisible();
});
