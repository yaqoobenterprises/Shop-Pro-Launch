import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { useInventoryCommand } from '../src/hooks/useInventoryCommand';
import { InventoryRequestError } from '../src/services/inventoryService';
const mock=vi.hoisted(()=>({write:vi.fn(),saved:vi.fn()}));
vi.mock('../src/lib/security',()=>({getSecurityPrincipal:()=>({id:'owner'})}));
vi.mock('../src/services/inventoryService',async(importOriginal)=>({...await importOriginal<typeof import('../src/services/inventoryService')>(),inventoryService:{write:mock.write}}));
function Harness(){const state=useInventoryCommand('shop',mock.saved);return <><button disabled={state.busy||Boolean(state.pending)} onClick={()=>{void state.run('IN',{id:'item',quantity:'2',note:'delivery'});void state.run('IN',{id:'item',quantity:'2',note:'delivery'});}}>Save</button>{state.pending&&!state.busy&&<button onClick={()=>void state.retry()}>Retry</button>}{state.error&&<p role="alert">{state.error}</p>}</>;}
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();});afterEach(cleanup);
it('retains one exact stock operation through a lost response and remount without automatically posting again',async()=>{
  mock.write.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce({id:'item',quantity:'12.000'});
  const view=render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByRole('button',{name:'Retry'});expect(mock.write).toHaveBeenCalledTimes(1);const original=mock.write.mock.calls[0];view.unmount();render(<Harness/>);expect(mock.write).toHaveBeenCalledTimes(1);fireEvent.click(screen.getByRole('button',{name:'Retry'}));await waitFor(()=>expect(mock.saved).toHaveBeenCalledTimes(1));expect(mock.write.mock.calls[1]).toEqual(original);expect(localStorage.getItem('shop-pro:inventory-pending:shop:owner')).toBeNull();
});
it('keeps an unconfirmed operation if access is later revoked, while definite first-attempt validation can be corrected',async()=>{
  mock.write.mockRejectedValueOnce(new Error('Connection lost')).mockRejectedValueOnce(new InventoryRequestError('Active owner or manager access required',true));
  render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Save'}));fireEvent.click(await screen.findByRole('button',{name:'Retry'}));await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('access required'));expect(localStorage.getItem('shop-pro:inventory-pending:shop:owner')).not.toBeNull();
});
