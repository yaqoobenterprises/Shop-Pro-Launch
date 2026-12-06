import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BusinessShortcuts } from '../src/components/layout/BusinessShortcuts';
import { writeViewUrl } from '../src/lib/workspaceRouting';
const state=vi.hoisted(()=>({role:'OWNER',active:true,demo:false,navigate:vi.fn()}));
vi.mock('../src/context/AuthContext',()=>({useAuth:()=>({user:{role:state.role},isDemoMode:state.demo})}));
vi.mock('../src/context/AppContext',()=>({useApp:()=>({booksActive:state.active,currentView:'books',setCurrentView:state.navigate})}));
beforeEach(()=>{state.role='OWNER';state.active=true;state.demo=false;state.navigate.mockReset();state.navigate.mockImplementation(writeViewUrl);window.history.replaceState({},'','/?view=books&tab=catalog');});
afterEach(cleanup);
it('opens inventory, customer and supplier sections directly with the correct selected state',()=>{
  render(<BusinessShortcuts/>);
  expect(screen.getByRole('button',{name:'Inventory'})).toHaveAttribute('aria-current','page');
  fireEvent.click(screen.getByRole('button',{name:'Customers'}));
  expect(state.navigate).toHaveBeenLastCalledWith('books','customers');
  expect(screen.getByRole('button',{name:'Customers'})).toHaveAttribute('aria-current','page');
  expect(screen.getByRole('button',{name:'Inventory'})).not.toHaveAttribute('aria-current');
  fireEvent.click(screen.getByRole('button',{name:'Suppliers'}));
  expect(state.navigate).toHaveBeenLastCalledWith('books','suppliers');
});
it('shows only customer access to cashiers and hides shortcuts before activation or in the legacy demo',()=>{
  state.role='CASHIER';const view=render(<BusinessShortcuts/>);
  expect(screen.getByRole('button',{name:'Customers'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'Inventory'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Suppliers'})).not.toBeInTheDocument();
  state.active=false;view.rerender(<BusinessShortcuts/>);expect(screen.queryAllByRole('button')).toHaveLength(0);
  state.active=true;state.demo=true;view.rerender(<BusinessShortcuts/>);expect(screen.queryAllByRole('button')).toHaveLength(0);
});
