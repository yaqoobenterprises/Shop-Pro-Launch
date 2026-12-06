import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { useAuth } from "./AuthContext";
import { EntryMode, getUserPreferences } from "../services/userPreferencesService";
import { isFeatureEnabled } from "../config/features";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
import { viewFromUrl, writeViewUrl } from '../lib/workspaceRouting';
import { useFinanceBookState } from '../hooks/useFinanceBookState';

export type AppView =
  | "chat"
  | "ai"
  | "dashboard"
  | "sales"
  | "accounts"
  | "reports"
  | "settings"
  | "books";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  message?: string;
}

interface AppContextType {
  currentView: AppView;
  booksActive: boolean;
  setCurrentView: (view: AppView, tab?: string) => void;
  entryMode: EntryMode;
  setEntryMode: (mode: EntryMode) => void;
  dataVersion: number;
  refreshData: () => void;
  toasts: ToastMessage[];
  showToast: (
    type: ToastMessage["type"],
    title: string,
    message?: string,
  ) => void;
  removeToast: (id: string) => void;
  isQuickExpenseOpen: boolean;
  setIsQuickExpenseOpen: (open: boolean) => void;
  isCommandPaletteOpen: boolean;
  setIsCommandPaletteOpen: (open: boolean) => void;
  isShortcutsHelpOpen: boolean;
  setIsShortcutsHelpOpen: (open: boolean) => void;
  newEntryRequestId: number;
  startNewEntry: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isCloudAccount } = useAuth();
  const entryModesEnabled = isFeatureEnabled("entryModes");
  const [currentView, updateCurrentView] = useState<AppView>(viewFromUrl);
  const setCurrentView = useCallback((view: AppView, tab?: string) => { writeViewUrl(view, tab); updateCurrentView(view); }, []);
  const [entryMode, setEntryMode] = useState<EntryMode>("chat");
  const [dataVersion, setDataVersion] = useState<number>(1);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isQuickExpenseOpen, updateQuickExpenseOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] =
    useState<boolean>(false);
  const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] =
    useState<boolean>(false);
  const [newEntryRequestId, setNewEntryRequestId] = useState(0);
  const booksActive = useFinanceBookState(user?.organization_id, user?.id, Boolean(isCloudAccount), dataVersion) === 'ACTIVE';
  const setIsQuickExpenseOpen = useCallback((open: boolean) => {
    if (open && booksActive) { writeViewUrl('books', 'money'); updateCurrentView('books'); }
    else updateQuickExpenseOpen(open);
  }, [booksActive]);
  useEffect(() => { const restore = () => updateCurrentView(viewFromUrl()); window.addEventListener('popstate', restore); return () => window.removeEventListener('popstate', restore); }, []);
  useEffect(() => { if (booksActive && !new URLSearchParams(window.location.search).has('view')) setCurrentView('books',user?.role==='CASHIER'?'sale':'overview'); }, [booksActive, setCurrentView, user?.role]);

  useEffect(() => {
    let active = true;
    if (!entryModesEnabled || !user?.id) {
      setEntryMode("chat");
      return () => {
        active = false;
      };
    }
    void getUserPreferences(user.id).then((preferences) => {
      if (active) setEntryMode(preferences.entry_mode);
    });
    return () => {
      active = false;
    };
  }, [entryModesEnabled, user?.id]);

  const refreshData = useCallback(() => {
    setDataVersion((v) => v + 1);
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
  }, []);

  const showToast = useCallback(
    (type: ToastMessage["type"], title: string, message?: string) => {
      const id = `toast-${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);

      // Auto dismiss after 4 seconds
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    [],
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const startNewEntry = useCallback(() => {
    if (booksActive) writeViewUrl('books', 'sale');
    setCurrentView(booksActive ? "books" : "chat");
    setNewEntryRequestId((requestId) => requestId + 1);
  }, [booksActive, setCurrentView]);

  useEffect(() => {
    if (currentView !== "chat" && currentView !== 'books') setNewEntryRequestId(0);
  }, [currentView]);

  // Global Keyboard Shortcuts (Ctrl+K, Ctrl+N, Ctrl+Shift+E, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Ctrl+K -> Command Palette
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Ctrl+N moves focus to the currently selected entry method.
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === "n"
      ) {
        e.preventDefault();
        startNewEntry();
        return;
      }

      // Ctrl+Shift+E -> New Quick Expense
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "e"
      ) {
        e.preventDefault();
        setIsQuickExpenseOpen(true);
        return;
      }

      // Escape -> close dialogs
      if (e.key === "Escape") {
        if (isCommandPaletteOpen) setIsCommandPaletteOpen(false);
        if (isQuickExpenseOpen) setIsQuickExpenseOpen(false);
        if (isShortcutsHelpOpen) setIsShortcutsHelpOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isCommandPaletteOpen,
    isQuickExpenseOpen,
    isShortcutsHelpOpen,
    startNewEntry,
    setIsQuickExpenseOpen,
  ]);

  return (
    <AppContext.Provider
      value={{
        currentView,
        booksActive,
        setCurrentView,
        entryMode,
        setEntryMode,
        dataVersion,
        refreshData,
        toasts,
        showToast,
        removeToast,
        isQuickExpenseOpen,
        setIsQuickExpenseOpen,
        isCommandPaletteOpen,
        setIsCommandPaletteOpen,
        isShortcutsHelpOpen,
        setIsShortcutsHelpOpen,
        newEntryRequestId, startNewEntry,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
