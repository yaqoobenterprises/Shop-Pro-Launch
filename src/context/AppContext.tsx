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

export type AppView =
  | "chat"
  | "dashboard"
  | "sales"
  | "accounts"
  | "parties"
  | "inventory"
  | "reports"
  | "settings";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  message?: string;
}

export type InventoryEntryRequest = { kind: "purchase" | "sale"; date: string; accountId?: string };

interface AppContextType {
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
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
  startExpenseEntry: () => void;
  newEntryKind: "expense" | "income";
  inventoryEntryRequest: InventoryEntryRequest | null;
  setInventoryEntryRequest: (request: InventoryEntryRequest | null) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const routes: Record<string, AppView> = { home:'dashboard', sales:'sales', stock:'inventory', udhaar:'parties', money:'accounts', expenses:'chat', reports:'reports', settings:'settings' };
const readRoute = () => routes[window.location.hash.slice(2).split('/')[0]] || 'dashboard';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const entryModesEnabled = isFeatureEnabled("entryModes");
  const [currentView, updateCurrentView] = useState<AppView>(readRoute);
  const setCurrentView = useCallback((view: AppView) => {
    const path = Object.entries(routes).find(([,value]) => value === view)?.[0] || 'home';
    if (!(view==="inventory"&&window.location.hash.startsWith("#/stock/")) && window.location.hash !== `#/${path}`) window.location.hash = `/${path}`;
    updateCurrentView(view);
  }, []);
  useEffect(() => { const back = () => updateCurrentView(readRoute()); window.addEventListener('hashchange', back); return () => window.removeEventListener('hashchange', back); }, []);
  const [entryMode, setEntryMode] = useState<EntryMode>(entryModesEnabled ? "both" : "chat");
  const [dataVersion, setDataVersion] = useState<number>(1);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isQuickExpenseOpen, setIsQuickExpenseOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] =
    useState<boolean>(false);
  const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] =
    useState<boolean>(false);
  const [newEntryRequestId, setNewEntryRequestId] = useState(0);
  const [newEntryKind, setNewEntryKind] = useState<"expense" | "income">("income");
  const [inventoryEntryRequest, updateInventoryEntryRequest] = useState<InventoryEntryRequest | null>(null);

  const setInventoryEntryRequest=useCallback((request:InventoryEntryRequest|null)=>{updateInventoryEntryRequest(request);if(request)window.location.hash=`/stock/${request.kind}`;},[]);

  useEffect(() => {
    let active = true;
    if (!entryModesEnabled || !user?.id) {
      setEntryMode(entryModesEnabled ? "both" : "chat");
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
    setInventoryEntryRequest({kind:"sale",date:new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Karachi"})});
    setCurrentView("inventory");
    setNewEntryKind("income");
    setNewEntryRequestId((requestId) => requestId + 1);
  }, [setCurrentView,setInventoryEntryRequest]);

  const startExpenseEntry = useCallback(() => {
    setCurrentView("chat");
    setNewEntryKind("expense");
    setNewEntryRequestId((requestId) => requestId + 1);
  }, [setCurrentView]);

  useEffect(() => {
    if (currentView !== "chat") setNewEntryRequestId(0);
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

      // Ctrl+N moves focus to the entry form.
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
        startExpenseEntry();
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
    startExpenseEntry,
  ]);

  return (
    <AppContext.Provider
      value={{
        currentView,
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
        newEntryRequestId, newEntryKind, startNewEntry, startExpenseEntry, inventoryEntryRequest, setInventoryEntryRequest,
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
