import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { DrilldownContext, type Drilldown } from "./DrilldownContext";
import { useAuth } from "./AuthContext";
import { EntryMode, getUserPreferences } from "../services/userPreferencesService";
import { isFeatureEnabled } from "../config/features";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";

export type AppView =
  | "chat"
  | "ai"
  | "dashboard"
  | "sales"
  | "credit"
  | "people"
  | "accounts"
  | "ledgers"
  | "inventory"
  | "reports"
  | "settings";

export type AccountSection = "assets" | "receivables" | "payables" | "chart";

export type LedgerTarget = { number?: string; sourceId?: string };
export type PersonEntry = { personId: string; action: "SALE" | "BILL" | "BORROW" | "PAY" | "LEND" | "RECEIVE" };

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  message?: string;
}

export type InventoryEntryRequest = { kind: "purchase" | "sale"; date: string; accountId?: string };

interface AppContextType {
  ledgerTarget: LedgerTarget;
  openAccountLedger: (target: LedgerTarget) => void;
  accountSection: AccountSection;
  setAccountSection: (section: AccountSection) => void;
  creditCustomerId: string | null;
  openCustomerCredit: (id: string) => void;
  openPartyAccount: (side: "receivables" | "payables", id?: string) => void;
  personEntry: PersonEntry | null;
  startPersonEntry: (entry: PersonEntry) => void;
  journalEntry: boolean;
  startJournalEntry: () => void;
  currentView: AppView;
  settingsOpen: boolean;
  closeSettings: () => void;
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isDemoMode } = useAuth();
  const accounting=isFeatureEnabled("accounting");
  const entryModesEnabled = isFeatureEnabled("entryModes");
  const [currentView, setWorkspaceView] = useState<AppView>("dashboard");
  const [drilldown, setDrilldown] = useState<Drilldown | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creditCustomerId, setCreditCustomerId] = useState<string | null>(null);
  const [personEntry,setPersonEntry]=useState<PersonEntry|null>(null);
  const [journalEntry,setJournalEntry]=useState(false);
  const [ledgerTarget, setLedgerTarget] = useState<LedgerTarget>({});
  const [accountSection, setAccountSection] = useState<AccountSection>("assets");
  const setCurrentView = useCallback((view: AppView) => {
    if (view === "settings") {
      if (isDemoMode) return;
      setSettingsOpen(true);
      return;
    }
    setDrilldown(null);
    setLedgerTarget({});
    setCreditCustomerId(null);
    setPersonEntry(null);
    setJournalEntry(false);
    if (view === "credit" || view === "accounts" || view === "ledgers") setAccountSection(view === "credit" ? "receivables" : "assets");
    setWorkspaceView(view === "credit" ? (accounting ? "people" : "accounts") :
      view === "ledgers" && accounting ? "accounts" : view);
    setSettingsOpen(false);
  }, [isDemoMode,accounting]);
  const openAccountLedger = useCallback((target: LedgerTarget) => { setCurrentView("ledgers"); setLedgerTarget(target); }, [setCurrentView]);
  const openCustomerCredit = useCallback((id: string) => { setCurrentView('credit'); setCreditCustomerId(id); }, [setCurrentView]);
  const openPartyAccount=useCallback((side:"receivables"|"payables",id?:string)=>{
    setCurrentView("accounts");setAccountSection(side);setCreditCustomerId(id || null);
  },[setCurrentView]);
  const startPersonEntry=useCallback((entry: PersonEntry)=>{
    setCurrentView("chat");
    setPersonEntry(entry);
  },[setCurrentView]);
  const startJournalEntry=useCallback(()=>{
    setCurrentView("chat");
    setJournalEntry(true);
  },[setCurrentView]);
  const openDrilldown = useCallback((request: Drilldown) => { setDrilldown(request); setWorkspaceView(request.view); setSettingsOpen(false); }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  useEffect(() => { setSettingsOpen(false); setDrilldown(null); setCreditCustomerId(null); setLedgerTarget({}); setPersonEntry(null); setJournalEntry(false); }, [user?.id, user?.organization_id, isDemoMode]);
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
  const [inventoryEntryRequest, setInventoryEntryRequest] = useState<InventoryEntryRequest | null>(null);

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
    setCurrentView("chat");
    setNewEntryKind("income");
    setNewEntryRequestId((requestId) => requestId + 1);
  }, [setCurrentView]);

  const startExpenseEntry = useCallback(() => {
    setCurrentView("chat");
    setNewEntryKind("expense");
    setNewEntryRequestId((requestId) => requestId + 1);
  }, [setCurrentView]);

  useEffect(() => {
    if (currentView !== "chat") setNewEntryRequestId(0);
  }, [currentView]);

  // Global Keyboard Shortcuts (Ctrl+N, Ctrl+Shift+E, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (settingsOpen && e.key !== "Escape") return;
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
    settingsOpen,
    isCommandPaletteOpen,
    isQuickExpenseOpen,
    isShortcutsHelpOpen,
    startNewEntry,
    startExpenseEntry,
  ]);

  return (
    <AppContext.Provider
      value={{
        ledgerTarget, openAccountLedger, accountSection, setAccountSection, creditCustomerId, openCustomerCredit, openPartyAccount, personEntry, startPersonEntry, journalEntry, startJournalEntry,
        currentView,
        settingsOpen: settingsOpen && !isDemoMode,
        closeSettings,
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
      <DrilldownContext.Provider value={{ request: drilldown, open: openDrilldown }}>{children}</DrilldownContext.Provider>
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
