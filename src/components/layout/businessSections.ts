import { LayoutDashboard, ReceiptText, ClipboardList, TicketsPlane, Boxes, Users, Truck, ShoppingBag, Banknote, WalletCards, Landmark, FileChartColumn, ChartNoAxesCombined, FileClock, SlidersHorizontal, UserRoundCog, type LucideIcon } from 'lucide-react';

export type FinanceTab = 'overview' | 'sale' | 'agency' | 'jobs' | 'payment' | 'customers' | 'suppliers' | 'purchase' | 'catalog' | 'money' | 'documents' | 'reports' | 'drafts' | 'setup' | 'staff' | 'accounts' | 'statements';
export interface FinanceLink { tab: FinanceTab; label: string; description: string; group: string; icon: LucideIcon; access?: 'MANAGER' | 'OWNER' }
export const financeNavigation: readonly FinanceLink[] = [
  { tab:'overview',label:'Overview',description:'Your shop at a glance, with current balances and work to follow up.',group:'Workspace',icon:LayoutDashboard,access:'MANAGER' },
  { tab:'sale',label:'New sale',description:'Printing, services and stationery on one bill.',group:'Workspace',icon:ReceiptText },
  { tab:'documents',label:'Entries',description:'Find posted bills, payments, returns and their original receipts.',group:'Workspace',icon:ReceiptText },
  { tab:'jobs',label:'Jobs',description:'Keep track of work, delivery dates and customer deposits.',group:'Workspace',icon:ClipboardList },
  { tab:'agency',label:'Ticket booking',description:'Keep provider money separate from your own fee.',group:'Workspace',icon:TicketsPlane },
  { tab:'catalog',label:'Inventory',description:'Your services, stock, prices and printing supplies.',group:'Stock & contacts',icon:Boxes,access:'MANAGER' },
  { tab:'customers',label:'Customers',description:'Customer details, payment terms and credit accounts.',group:'Stock & contacts',icon:Users },
  { tab:'suppliers',label:'Suppliers',description:'Suppliers, booking providers and the people you pay.',group:'Stock & contacts',icon:Truck,access:'MANAGER' },
  { tab:'purchase',label:'Purchases',description:'Receive stock and record what you paid or still owe.',group:'Stock & contacts',icon:ShoppingBag,access:'MANAGER' },
  { tab:'payment',label:'Payments',description:'Receive customer payments or settle supplier balances.',group:'Accounting',icon:Banknote },
  { tab:'money',label:'Money & checks',description:'Expenses, owner money and daily cash and paper checks.',group:'Accounting',icon:WalletCards },
  { tab:'statements',label:'Statements',description:'Follow the movement in customer, supplier and payment accounts.',group:'Accounting',icon:FileChartColumn },
  { tab:'accounts',label:'Payment accounts',description:'Manage your cash, bank and wallet accounts.',group:'Accounting',icon:Landmark,access:'OWNER' },
  { tab:'reports',label:'Reports',description:'Profit, balances, stock and accounting checks.',group:'Insights',icon:ChartNoAxesCombined,access:'MANAGER' },
  { tab:'drafts',label:'Device drafts',description:'Review unfinished entries saved on this device.',group:'Manage',icon:FileClock },
  { tab:'setup',label:'Opening balances',description:'Prepare and verify the starting point for your shop.',group:'Manage',icon:SlidersHorizontal,access:'OWNER' },
  { tab:'staff',label:'Team access',description:'Invite staff and manage their shop access.',group:'Manage',icon:UserRoundCog,access:'OWNER' },
];
export function financeLinks(role: string | undefined, active = true) {
  const manager = role === 'OWNER' || role === 'MANAGER';
  return financeNavigation.filter(link => role && (!link.access || (link.access === 'OWNER' ? role === 'OWNER' : manager)) && (active || ['setup','catalog','customers','suppliers','accounts','staff','drafts'].includes(link.tab)));
}
