import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),rows:vi.fn(),requireCloud:vi.fn(),demo:vi.fn()}));
vi.mock('../src/lib/security',()=>({getSecurityPrincipal:()=>({id:'user-a',organizationId:'shop-a',role:'OWNER'})}));
vi.mock('../src/lib/supabase',()=>({getSupabaseClient:()=>({rpc:mocks.rpc})}));
vi.mock('../src/services/ledgerService',()=>({ledgerService:{getAllFilteredTransactions:mocks.rows}}));
vi.mock('../src/services/ledgerReadPolicy',()=>({isDemoOrganization:mocks.demo,requireAuthoritativeCloudRead:mocks.requireCloud}));
import {loadPeriodAnalytics} from '../src/services/periodAnalyticsService';
const range={startDate:'2026-11-01',endDate:'2026-11-03'};
const event=()=>({id:'sale-1',business_date:'2026-11-02',type:'income',category_id:'category-a',category_name:'Sale',revenue_paisa:100000,cogs_paisa:35000,material_cost_paisa:15000,wastage_paisa:0,business_expense_paisa:10000,other_paisa:0,adjustment_dir:null});
beforeEach(()=>{vi.clearAllMocks();mocks.demo.mockReturnValue(false);mocks.requireCloud.mockResolvedValue(undefined);});
describe('shared profit analytics API',()=>{
 it('uses complete economic events, includes unpaid costs and fills empty days',async()=>{
  mocks.rpc.mockResolvedValue({data:[event()],error:null});const result=await loadPeriodAnalytics(range);
  expect(result.totals.net_profit_paisa).toBe(40000);expect(result.trend.map(day=>day.net_profit_paisa)).toEqual([0,40000,0]);
  expect(mocks.rpc).toHaveBeenCalledWith('shop_period_events',{target_shop:'shop-a',start_date:range.startDate,end_date:range.endDate});
  expect(mocks.rows).not.toHaveBeenCalled();
 });
 it('filters the shared records consistently for type and category',async()=>{
  mocks.rpc.mockResolvedValue({data:[event()],error:null});const result=await loadPeriodAnalytics({...range,type:'income',categoryId:'category-a'});
  expect(result.records).toHaveLength(1);expect(result.totals.income_paisa).toBe(100000);
 });
 it('rejects failed, incomplete or unsafe values instead of reporting cash as profit',async()=>{
  mocks.rpc.mockResolvedValueOnce({data:null,error:new Error('denied')});await expect(loadPeriodAnalytics(range)).rejects.toThrow('Profit unavailable');
  mocks.rpc.mockResolvedValueOnce({data:{totals:{}},error:null});await expect(loadPeriodAnalytics(range)).rejects.toThrow('incomplete');
  mocks.rpc.mockResolvedValueOnce({data:[{...event(),cogs_paisa:Number.MAX_SAFE_INTEGER+1}],error:null});await expect(loadPeriodAnalytics(range)).rejects.toThrow('precision');
 });
 it('keeps demo records isolated',async()=>{mocks.demo.mockReturnValue(true);mocks.rows.mockResolvedValue([]);expect((await loadPeriodAnalytics(range)).source).toBe('demo');expect(mocks.rpc).not.toHaveBeenCalled();});
 it('never falls back to queued cash records after cloud rejection',async()=>{mocks.requireCloud.mockRejectedValue(new Error('Reconnect'));await expect(loadPeriodAnalytics(range)).rejects.toThrow('Reconnect');expect(mocks.rows).not.toHaveBeenCalled();});
 it('marks missing historical sale costs so the UI cannot present recorded cash as verified profit',async()=>{
  mocks.rpc.mockResolvedValue({data:[{...event(),legacy_cost_unknown:true}],error:null});
  expect((await loadPeriodAnalytics(range)).totals.costs_complete).toBe(false);
 });
});
