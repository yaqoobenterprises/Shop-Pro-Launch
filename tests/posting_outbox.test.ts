import 'fake-indexeddb/auto';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),session:vi.fn()}));
vi.mock('../src/lib/supabase',()=>({getSupabaseClient:()=>({rpc:mocks.rpc}),hasActiveSupabaseSession:mocks.session}));
import {setSecurityPrincipal} from '../src/lib/security';
import {durableStore} from '../src/services/durableStore';
import {flushPostings,pendingPostings,postDurably,queuePosting,restorePostings} from '../src/services/postingOutbox';
const args=(id:string)=>({target_shop:'shop-a',document_key:id,payload:{kind:'sale',lines:[]}});
beforeEach(async()=>{await durableStore('outbox','readwrite',store=>store.clear());vi.resetAllMocks();setSecurityPrincipal({id:'owner-a',organizationId:'shop-a',role:'OWNER',fullName:'Owner'});Object.defineProperty(navigator,'onLine',{value:true,configurable:true});mocks.session.mockResolvedValue(true);});
describe('durable inventory posting',()=>{
 it('retains committed work while offline, then confirms one stable request after reopening',async()=>{
  Object.defineProperty(navigator,'onLine',{value:false,configurable:true});await postDurably('shop-a','sale-a','record_inventory_document',args('sale-a'));
  expect((await pendingPostings())[0].requestId).toBe('sale-a');expect(mocks.rpc).not.toHaveBeenCalled();
  // Resetting modules loses every JS in-memory queue, while IndexedDB survives.
  vi.resetModules();Object.defineProperty(navigator,'onLine',{value:true,configurable:true});mocks.rpc.mockResolvedValue({data:'sale-a',error:null});
  const reopened=await import('../src/services/postingOutbox');
  (await import('../src/lib/security')).setSecurityPrincipal({id:'owner-a',organizationId:'shop-a',role:'OWNER',fullName:'Owner'});
  await reopened.flushPostings();expect(await reopened.pendingPostings()).toEqual([]);expect(mocks.session).toHaveBeenCalledWith('owner-a');expect(mocks.rpc).toHaveBeenCalledOnce();
 });
 it('retries a lost acknowledgement with the same ID; concurrent flush calls share one flight',async()=>{
  mocks.rpc.mockRejectedValueOnce(new Error('Network lost'));await expect(postDurably('shop-a','sale-b','record_inventory_document',args('sale-b'))).rejects.toThrow('Network lost');
  expect((await pendingPostings())[0].status).toBe('failed');mocks.rpc.mockResolvedValue({data:'sale-b',error:null});
  await Promise.all([flushPostings(true),flushPostings(true)]);expect(mocks.rpc).toHaveBeenCalledTimes(2);expect(mocks.rpc.mock.calls.every(call=>call[1].document_key==='sale-b')).toBe(true);expect(await pendingPostings()).toEqual([]);
 });
 it('does not replay another shop or another user requests',async()=>{
  await queuePosting('shop-a','sale-c','record_inventory_document',args('sale-c'));setSecurityPrincipal({id:'owner-b',organizationId:'shop-b',role:'OWNER',fullName:'Other'});await flushPostings(true);expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it('blocks a reused request with different data and a mismatched server receipt',async()=>{
  await queuePosting('shop-a','sale-d','record_inventory_document',args('sale-d'));
  await expect(queuePosting('shop-a','sale-d','record_inventory_document',{...args('sale-d'),payload:{kind:'purchase'}})).rejects.toThrow('different');
  mocks.rpc.mockResolvedValue({data:'wrong-receipt',error:null});await flushPostings();expect((await pendingPostings())[0].status).toBe('failed');
 });
});

describe('atomic preparation and acknowledgement',()=>{
 it('commits the request and recovery reference together, then clears both after acknowledgement',async()=>{
  const key='inventory-draft';
  await queuePosting('shop-a','atomic-sale','record_inventory_document',args('atomic-sale'),{key,value:{id:'atomic-sale',input:args('atomic-sale').payload}});
  expect(await durableStore('drafts','readonly',store=>store.get(key))).toMatchObject({id:'atomic-sale'});
  mocks.rpc.mockResolvedValue({data:'atomic-sale',error:null});await flushPostings();
  expect(await durableStore('drafts','readonly',store=>store.get(key))).toBeUndefined();expect(await pendingPostings()).toEqual([]);
 });
});

it('exports and restores pending stock work with the original request identity',async()=>{
 await queuePosting('shop-a','recovered-sale','record_inventory_document',args('recovered-sale'));
 const {createLocalRecoveryBundle,restoreLocalRecoveryBundle}=await import('../src/services/localRecoveryBundle');
 const bundle=await createLocalRecoveryBundle('shop-a',[],[],null,false,'2026-12-14T00:00:00Z',await pendingPostings());
 await durableStore('outbox','readwrite',store=>store.clear());
 const result=await restoreLocalRecoveryBundle(bundle,'shop-a',{getQueue:async()=>[],getDrafts:async()=>[],saveQueueItem:async()=>{},saveDraft:async()=>{},restorePostings});
 expect(result.inventoryPostings).toBe(1);expect((await pendingPostings())[0].requestId).toBe('recovered-sale');
 mocks.rpc.mockResolvedValue({data:'recovered-sale',error:null});await flushPostings();await flushPostings();expect(mocks.rpc).toHaveBeenCalledOnce();
});
