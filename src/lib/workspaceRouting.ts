import type { AppView } from '../context/AppContext';
const VIEWS: readonly string[] = ['chat', 'ai', 'dashboard', 'sales', 'accounts', 'reports', 'settings', 'books'];
export function viewFromUrl(): AppView {
  if (typeof window === 'undefined') return 'dashboard';
  const value = new URLSearchParams(window.location.search).get('view');
  return value && VIEWS.includes(value) ? value as AppView : 'dashboard';
}
export const WORKSPACE_NAVIGATION = 'shop-pro:workspace-navigation';
export function writeViewUrl(view: AppView, tab?: string) {
  const url = new URL(window.location.href); url.searchParams.set('view', view);
  if (view === 'books' && tab) url.searchParams.set('tab', tab);
  if (view !== 'books') url.searchParams.delete('tab');
  if (url.href !== window.location.href) window.history.pushState({}, '', url);
  window.dispatchEvent(new Event(WORKSPACE_NAVIGATION));
}
