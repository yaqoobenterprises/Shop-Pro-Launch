import { useSyncExternalStore } from 'react';
import { WORKSPACE_NAVIGATION } from '../lib/workspaceRouting';
const read = () => new URLSearchParams(window.location.search).get('tab') || 'overview';
function subscribe(change: () => void) {
  window.addEventListener(WORKSPACE_NAVIGATION, change); window.addEventListener('popstate', change);
  return () => { window.removeEventListener(WORKSPACE_NAVIGATION, change); window.removeEventListener('popstate', change); };
}
export const useBusinessTab = () => useSyncExternalStore(subscribe, read, () => 'overview');
