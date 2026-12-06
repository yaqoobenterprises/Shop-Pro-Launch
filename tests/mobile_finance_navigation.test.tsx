import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MobileNav } from '../src/components/layout/MobileNav';
import { TooltipProvider } from '../src/components/ui/tooltip';
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), active: true, role: 'OWNER' }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ currentView: 'books', booksActive: mocks.active, setCurrentView: mocks.navigate }) }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { role: mocks.role }, hasPinSetup: false, lock: vi.fn() }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.active = true; mocks.role = 'OWNER'; });
describe('phone navigation after accounting cutover', () => {
  it('opens the everyday books directly instead of routing new sales into the historical cashbook', () => {
    render(<MobileNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Sale', exact: true }));
    expect(mocks.navigate).toHaveBeenCalledWith('books', 'sale');
    expect(screen.getByRole('button', { name: 'Reports', exact: true })).toBeInTheDocument();
  });
  it('offers cashiers their drafts while preserving the legacy navigation before cutover', () => {
    mocks.role = 'CASHIER'; const { unmount } = render(<MobileNav />);
    expect(screen.getByRole('button', { name: 'Drafts', exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reports', exact: true })).not.toBeInTheDocument();
    unmount(); mocks.active = false; render(<MobileNav />);
    fireEvent.click(screen.getByRole('button', { name: 'Cashbook', exact: true }));
    expect(mocks.navigate).toHaveBeenCalledWith('chat');
  });
  it('opens integrated inventory from More and closes the phone menu after selection',()=>{
    render(<TooltipProvider><MobileNav/></TooltipProvider>);
    fireEvent.click(screen.getByRole('button',{name:'More navigation options'}));
    fireEvent.click(screen.getByRole('button',{name:'Inventory',exact:true}));
    expect(mocks.navigate).toHaveBeenLastCalledWith('books','catalog');
    expect(screen.queryByRole('button',{name:'Inventory',exact:true})).not.toBeInTheDocument();
  });
});
