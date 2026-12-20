import { createContext, useContext, useSyncExternalStore, type AnchorHTMLAttributes } from "react";
import { Router } from "./router";
export const RouterContext = createContext<Router | null>(null);
export function useRouter() { const router = useContext(RouterContext); if (!router) throw new Error("Router is required"); return router; }
export function useRoute() { const r = useRouter(); return useSyncExternalStore(r.subscribe, r.getSnapshot, r.getSnapshot); }
export function Link({ href = "/overview", onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const router = useRouter();
  return <a {...props} href={href} onClick={e => {
    onClick?.(e);
    if (!e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !props.target) { e.preventDefault(); router.navigate(href); }
  }} />;
}
