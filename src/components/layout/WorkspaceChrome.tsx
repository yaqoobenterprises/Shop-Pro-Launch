import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const Chrome = createContext<{
  title: HTMLElement | null; toolbar: HTMLElement | null; hasTitle: boolean;
  setTitle: (node: HTMLDivElement | null) => void;
  setToolbar: (node: HTMLDivElement | null) => void;
  setHasTitle: (value: boolean) => void;
} | null>(null);

/** Page-owned controls keep their React state and focus in shell-owned DOM slots. */
export function WorkspaceChrome({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<HTMLDivElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [hasTitle, setHasTitle] = useState(false);
  const value = useMemo(() => ({ title, toolbar, hasTitle, setTitle, setToolbar, setHasTitle }), [title, toolbar, hasTitle]);
  return <Chrome.Provider value={value}>{children}</Chrome.Provider>;
}
export const useWorkspaceChrome = () => useContext(Chrome);

export function WorkspaceTitle({ children }: { children: ReactNode }) {
  const chrome = useWorkspaceChrome();
  const target = chrome?.title, register = chrome?.setHasTitle;
  useLayoutEffect(() => {
    if (!target || !register) return;
    register(true);
    return () => register(false);
  }, [target, register]);
  if (!chrome) return children;
  return target ? createPortal(children, target) : null;
}
export function WorkspaceToolbar({ children, className = "" }: { children: ReactNode; className?: string }) {
  const chrome = useWorkspaceChrome();
  if (!chrome) return children;
  return chrome.toolbar ? createPortal(<div className={className}>{children}</div>, chrome.toolbar) : null;
}
