import { ReferenceControlsContext } from "../common/referenceControls";
import "../../design-system/reference-workspaces.css";
import { getOfflineAccountOperations, enqueueOfflineAccountOperation } from "../../services/offlineAccountStore";
import { withDeviceLedgerLock } from "../../services/deviceLedgerLock";
import { LoadingShape } from "../common/LoadingShape";
import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../../lib/ledgerRefresh";
import { SettingsNavigation, SettingsMobileBack } from "./SettingsNavigation";
import { filterSettingsCategories, type CategoryTab } from "./categoryFilter";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../ui/dropdown-menu";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { AppearancePicker } from "./AppearancePicker";
import { RecoveryTools } from "./RecoveryTools";
import { prepareSettingsExport } from "../../services/settingsExportService";
import { useConfirmation } from "../common/useConfirmation";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { Select } from "../common/Select";
import {
  getSupabaseClient,
  hasConfiguredCloudSession,
  SupabaseSessionRequiredError,
} from "../../lib/supabase";
import { Category } from "../../types/ledger";
import { getKarachiBusinessDate } from "../../lib/dates";
import { getSecurityPrincipal } from "../../lib/security";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { isPermissionOrAuthError } from "../../services/ledgerService";
import { canRestoreDatabase } from "../../lib/permissions";
import {
  enqueueOfflineTransaction,
  getOfflineQueue,
} from "../../services/offlineQueue";
import {
  getOfflineDrafts,
  saveOfflineDraft,
} from "../../services/offlineDraftStore";
import { isTauriEnvironment } from "../../services/sqliteEngine";
import { sqliteRepository } from "../../services/sqliteRepository";
import {
  createLocalRecoveryBundle,
  restoreLocalRecoveryBundle,
} from "../../services/localRecoveryBundle";
import {
  Layers,
  Sun,
  Plus,
  Edit2,
  Check,
  X,
  Trash2,
  UserRound,
  ShieldCheck,
  Languages,
  Globe,
  Database, Download, FileInput, Ellipsis,
} from "lucide-react";
import { PaperRegisterImportModal } from "./PaperRegisterImportModal";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useTheme } from "../../design-system/useTheme";
import { DEMO_ORGANIZATION_ID } from "../../services/demoModeService";
import { SEED_CATEGORIES } from "../../parser/matcher";
import { RegionSettingsSection } from "./RegionSettingsSection";
import { UserPreferencesSection } from "./UserPreferencesSection";
import { ProfileSettingsSection } from "./ProfileSettingsSection";
import { SecuritySettingsSection } from "./SecuritySettingsSection";
import { useI18n } from "../../i18n";
import { isFeatureEnabled } from "../../config/features";

async function requireSettingsCloudSession(userId: string): Promise<void> {
  if (!(await hasConfiguredCloudSession(userId))) {
    throw new SupabaseSessionRequiredError();
  }
}

export const LedgerSettingsView: React.FC = () => {
  const { confirm, confirmationDialog } = useConfirmation(true);
  const { t } = useI18n();
  const { user } = useAuth();
  const { showToast } = useApp();
  const isDemo = getSecurityPrincipal()?.organizationId === DEMO_ORGANIZATION_ID;
  const preferencesEnabled = isFeatureEnabled("languageUr") || isFeatureEnabled("entryModes");
  const [activeSettingsSection, setActiveSettingsSection] = useState("profile");
  const [mobileDetail, setMobileDetail] = useState(false);
  const [categoryTab, setCategoryTab] = useState<CategoryTab>("income");
  const [categoryQuery, setCategoryQuery] = useState("");
  const cache = useWorkspaceReadCache();
  const [categories, setCategories] = useState<Category[]>(() => cache?.get<Category[]>("settings:categories") || []);
  const [isLoading, setIsLoading] = useState(true);
  const [categoriesLoadError, setCategoriesLoadError] = useState(false);
  const [categoriesLoadMessage, setCategoriesLoadMessage] = useState("");
  const [categoriesReadOnly, setCategoriesReadOnly] = useState(false);
  const [showPaperImport, setShowPaperImport] = useState(false);
  const exportRecordsRef = useRef(false);
  const [isExportingRecords, setIsExportingRecords] = useState(false);
  const [isExportingLocalData, setIsExportingLocalData] = useState(false);
  const [isRestoringLocalData, setIsRestoringLocalData] = useState(false);
  const localRecoveryInputRef = useRef<HTMLInputElement>(null);
  const [, setAppearance, appearance] = useTheme();
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryKind, setNewCategoryKind] =
    useState<Category["kind"]>("income");

  const settingsNavigationGroups = [
    {
      label: "Personal",
      items: [
        { id: "profile", label: "Profile", Icon: UserRound },
        { id: "security", label: "Security", Icon: ShieldCheck },
      ],
    },
    {
      label: "Preferences",
      items: [
        ...(preferencesEnabled
          ? [{ id: "user-preferences", label: t("settings.language"), Icon: Languages }]
          : []),
        { id: "appearance", label: t("settings.appearance"), Icon: Sun },
        { id: "region", label: "Regional", Icon: Globe },
      ],
    },
    {
      label: "Workspace",
      items: [
        { id: "categories", label: t("settings.categories"), Icon: Layers },
      ],
    },
    {
      label: "Data",
      items: [
        { id: "exports", label: "Exports", Icon: Download },
        { id: "data-tools", label: "Backup & recovery", Icon: Database },
        { id: "import", label: "Import", Icon: FileInput },
      ],
    },
  ];

  // Category Edit State
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const visibleCategories = filterSettingsCategories(categories, categoryTab, categoryQuery, editingCatId);

  const readRequest = useRef(0);
  const loadData = useCallback(async () => {
    const request = ++readRequest.current;
    setIsLoading(true);
    const principal = getSecurityPrincipal();
    if (!principal) {
      setCategoriesReadOnly(true);
      setCategoriesLoadError(true);
      setCategoriesLoadMessage("Sign in to this shop to view or edit categories.");
      setIsLoading(false);
      return;
    }
    if (principal.organizationId === DEMO_ORGANIZATION_ID) {
      setCategories(SEED_CATEGORIES.map((category, index) => ({
        id: category.id,
        name: category.name,
        kind: category.kind,
        unusual_amount_limit_paisa: category.unusualLimitPaisa,
        is_default: true,
        is_active: true,
        display_order: index + 1,
        created_at: new Date(0).toISOString(),
      })));
      setIsLoading(false);
      return;
    }

    const cacheKey = "settings:categories";
    try {
      const loaded = await readWorkspace(cache, cacheKey, async () => {
      await requireSettingsCloudSession(principal.id);
      const supabase = getSupabaseClient();
      const { data: cats, error: categoriesError } = await supabase
        .from("categories")
        .select("*")
        .eq("organization_id", principal.organizationId)
        .order("display_order", { ascending: true });
      if (categoriesError) throw categoriesError;
      return (cats || []) as Category[];
      });
      if (request !== readRequest.current) return;
      setCategories(loaded);
      setCategoriesLoadError(false);
      setCategoriesLoadMessage("");
      setCategoriesReadOnly(false);
    } catch (err) {
      if (request !== readRequest.current) return;
      console.error("Error fetching settings data:", err);
      setCategoriesReadOnly(true);
      setCategoriesLoadError(true);
      setCategoriesLoadMessage(
        err instanceof SupabaseSessionRequiredError
          ? "Your cloud session is missing or has expired. Sign in again to view or edit categories."
          : isPermissionOrAuthError(err)
            ? "This account cannot access this shop's categories. Check its shop membership or sign in with the correct account."
            : "Categories could not be refreshed. The rest of Settings is available; reconnect and retry to view or edit them.",
      );
      // A rejected cloud read must not expose an older shop's categories.
      if (err instanceof SupabaseSessionRequiredError || isPermissionOrAuthError(err)) setCategories([]);
      // A temporary network failure may leave this session's already-rendered list read-only.
    } finally {
      if (request === readRequest.current) setIsLoading(false);
    }
  }, [cache]);

  const cancelRead = useCallback(() => { readRequest.current++; }, []);
  useEffect(() => {
    void loadData();
    return cancelRead;
  }, [loadData, cancelRead]);
  useLedgerRefresh(loadData);

  const handleSaveCategory = async (id: string) => {
    if (categoriesReadOnly || isLoading) return;
    if (getSecurityPrincipal()?.organizationId === DEMO_ORGANIZATION_ID) {
      showToast("info", "Demo settings are read-only");
      return;
    }
    const supabase = getSupabaseClient();
    const principal = getSecurityPrincipal();
    if (!principal) return;

    try {
      if (!editName.trim()) {
        showToast("error", "Check category details", "Enter a category name.");
        return;
      }
      await requireSettingsCloudSession(principal.id);
      const { error } = await supabase
        .from("categories")
        .update({
          name: editName.trim(),
        })
        .eq("id", id)
        .eq("organization_id", principal.organizationId);
      if (error) throw error;

      setEditingCatId(null);
      window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
      await loadData();
      showToast("success", "Category updated");
    } catch (err) {
      console.error("Error updating category:", err);
      showToast("error", "Category not updated", "Check the name and try again.");
    }
  };

  const handleAddCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (categoriesReadOnly || isLoading) return;
    if (getSecurityPrincipal()?.organizationId === DEMO_ORGANIZATION_ID) {
      showToast("info", "Demo settings are read-only");
      return;
    }
    const name = newCategoryName.trim();
    const principal = getSecurityPrincipal();
    if (!name || !principal) {
      showToast("error", "Check category details", "Enter a category name.");
      return;
    }

    const supabase = getSupabaseClient();
    try {
      await requireSettingsCloudSession(principal.id);
      const { error } = await supabase.from("categories").insert({
        id: crypto.randomUUID(),
        organization_id: principal.organizationId,
        name,
        kind: newCategoryKind,
        is_default: false,
        is_active: true,
        display_order: categories.length + 1,
      });
      if (error) throw error;
      setNewCategoryName("");
      setIsAddingCategory(false);
      window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
      await loadData();
      showToast("success", "Category added");
    } catch (err) {
      console.error("Error adding category:", err);
      showToast("error", "Category not added", "A category with this name may already exist.");
    }
  };

  const handleRemoveCategory = async (category: Category) => {
    if (categoriesReadOnly || isLoading) return;
    if (getSecurityPrincipal()?.organizationId === DEMO_ORGANIZATION_ID) {
      showToast("info", "Demo settings are read-only");
      return;
    }
    if (!await confirm({ title: `Remove ${category.name}?`, description: "Categories with ledger history will be archived to preserve reports.", action: "Remove category" })) {
      return;
    }
    const supabase = getSupabaseClient();
    const principal = getSecurityPrincipal();
    if (!principal) return;

    try {
      await requireSettingsCloudSession(principal.id);
      const [transactions, drafts] = await Promise.all([
        supabase
          .from("transactions")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", principal.organizationId)
          .eq("category_id", category.id),
        supabase
          .from("transaction_drafts")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", principal.organizationId)
          .eq("category_id", category.id),
      ]);
      if (transactions.error) throw transactions.error;
      if (drafts.error) throw drafts.error;
      const hasHistory = (transactions.count || 0) + (drafts.count || 0) > 0;

      if (hasHistory) {
        const { error } = await supabase
          .from("categories")
          .update({ is_active: false })
          .eq("id", category.id)
          .eq("organization_id", principal.organizationId);
        if (error) throw error;
        showToast("success", "Category archived", "Its existing transactions and reports are unchanged.");
      } else {
        const { error } = await supabase
          .from("categories")
          .delete()
          .eq("id", category.id)
          .eq("organization_id", principal.organizationId);
        if (error) throw error;
        showToast("success", "Category removed");
      }
      window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
      await loadData();
    } catch (err) {
      console.error("Error removing category:", err);
      showToast("error", "Category not removed", "It may still be used by a saved entry.");
    }
  };

  const handleRestoreCategory = async (category: Category) => {
    if (categoriesReadOnly || isLoading) return;
    if (getSecurityPrincipal()?.organizationId === DEMO_ORGANIZATION_ID) {
      showToast("info", "Demo settings are read-only");
      return;
    }
    const supabase = getSupabaseClient();
    const principal = getSecurityPrincipal();
    if (!principal) return;

    try {
      await requireSettingsCloudSession(principal.id);
      const { error } = await supabase
        .from("categories")
        .update({ is_active: true })
        .eq("id", category.id)
        .eq("organization_id", principal.organizationId);
      if (error) throw error;
      window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
      await loadData();
      showToast("success", "Category restored");
    } catch (err) {
      console.error("Error restoring category:", err);
      showToast("error", "Category not restored", "Please try again.");
    }
  };

  const handleToggleAppearance = (theme: "light" | "dark" | "system") => {
    setAppearance(theme);
    try {
      localStorage.setItem("yaqoob-theme", theme);
    } catch (err) {
      console.error("Could not save appearance preference:", err);
      showToast(
        "warning",
        "Theme changed for this session",
        "Browser storage is unavailable, so this choice may not survive a reload.",
      );
    }
  };

  const exportEverything = async (format: "csv" | "json") => {
    if (exportRecordsRef.current) return;
    if (isDemo) {
      showToast("info", "Demo exports are unavailable");
      return;
    }
    exportRecordsRef.current = true;
    setIsExportingRecords(true);
    try {
      const file = await prepareSettingsExport(format);
      const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = file.filename;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch (error) {
      showToast("error", "Export not completed", error instanceof Error ? error.message : "Reconnect and try again.");
    } finally {
      exportRecordsRef.current = false;
      setIsExportingRecords(false);
    }
  };

  const exportLocalRecoveryBundle = async () => {
    const principal = getSecurityPrincipal();
    if (!principal) {
      showToast("error", "Local backup unavailable", "Sign in to this shop before exporting device data.");
      return;
    }

    setIsExportingLocalData(true);
    try {
      const [queue, drafts, operations] = await withDeviceLedgerLock(principal.organizationId, () => Promise.all([
        getOfflineQueue(),
        getOfflineDrafts(principal.organizationId),
        getOfflineAccountOperations(principal.organizationId),
      ]));
      let sqliteBackup: unknown = null;
      if (isTauriEnvironment() && canRestoreDatabase(user?.role)) {
        const sqliteJson = await sqliteRepository.exportDatabaseBackup(principal.organizationId);
        const validation = sqliteRepository.validateDatabaseBackup(
          sqliteJson,
          principal.organizationId,
        );
        if (!validation.valid || !validation.archive) {
          throw new Error(validation.error || "The device database backup did not validate.");
        }
        sqliteBackup = validation.archive;
      }

      const bundle = await createLocalRecoveryBundle(
        principal.organizationId,
        queue,
        drafts,
        sqliteBackup,
        isTauriEnvironment() && !sqliteBackup,
        undefined, operations, principal.id,
      );
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `shop_pro_local_recovery_${getKarachiBusinessDate()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      showToast(
        "success",
        "Device recovery file downloaded",
        `${bundle.indexedDb.queuedTransactions.length} queued transaction(s) and ${bundle.indexedDb.offlineDrafts.length} offline draft(s) and ${bundle.indexedDb.accountOperations?.length ?? 0} pending account operation(s) included. Store the file securely; it contains business data.`,
      );
    } catch (err) {
      console.error("Error exporting local recovery data:", err);
      showToast(
        "error",
        "Device backup failed",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setIsExportingLocalData(false);
    }
  };

  const importLocalRecoveryBundle = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const principal = getSecurityPrincipal();
    if (!principal) {
      showToast("error", "Local recovery unavailable", "Sign in to this shop before restoring device data.");
      return;
    }
    if (!await confirm({ title: "Restore device recovery?", description: "Pending work will be added without replacing existing entries. If this file contains a SQLite snapshot, the current shop's local SQLite data will be replaced transactionally.", action: "Restore device" })) {
      return;
    }

    setIsRestoringLocalData(true);
    try {
      const bundle = JSON.parse(await file.text());
      const restored = await withDeviceLedgerLock(principal.organizationId, () => restoreLocalRecoveryBundle(
        bundle,
        principal.organizationId,
        {
          actorId: principal.id,
          getAccountOperations: getOfflineAccountOperations,
          saveAccountOperation: operation => enqueueOfflineAccountOperation(operation, operation.kind === "CREATE" ? operation.account : undefined, true),
          getQueue: getOfflineQueue,
          getDrafts: getOfflineDrafts,
          saveQueueItem: enqueueOfflineTransaction,
          saveDraft: saveOfflineDraft,
          ...(isTauriEnvironment() && canRestoreDatabase(user?.role)
            ? {
                restoreSqliteBackup: async (backup: unknown) => {
                  const validation = sqliteRepository.validateDatabaseBackup(
                    JSON.stringify(backup),
                    principal.organizationId,
                  );
                  if (!validation.valid) {
                    throw new Error(
                      validation.error || "The SQLite backup did not validate.",
                    );
                  }
                  await sqliteRepository.restoreDatabaseBackup(
                    JSON.stringify(backup),
                    principal.organizationId,
                  );
                },
              }
            : {}),
        },
      ));
      showToast(
        "success",
        "Device recovery restored",
        `${restored.queuedTransactions} pending transaction(s) and ${restored.offlineDrafts} draft(s) restored with ${restored.accountOperations} pending account operation(s).`,
      );
    } catch (error) {
      console.error("Error restoring local recovery data:", error);
      showToast(
        "error",
        "Device recovery failed",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsRestoringLocalData(false);
    }
  };

  return (
    <ReferenceControlsContext.Provider value={true}><div className={`sp-workspace-page settings-page settings-v2 reference-settings${mobileDetail ? " settings-v2--detail" : ""}`}>
      {confirmationDialog}
      <WorkspacePageHeader view="settings" />

      {showPaperImport && (
        <PaperRegisterImportModal
          onClose={() => setShowPaperImport(false)}
          onImportComplete={() => {
            setShowPaperImport(false);
            window.dispatchEvent(new Event("shop-pro:local-ledger-change"));
            loadData();
          }}
        />
      )}

      <div className="settings-layout">
        <SettingsNavigation groups={settingsNavigationGroups} active={activeSettingsSection} onNavigate={id => {
          setActiveSettingsSection(id); setMobileDetail(true);
        }} />
        <div className="settings-content">
          <SettingsMobileBack onBack={() => setMobileDetail(false)} />
          <div id="settings-panel-profile" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "profile")?.label || "profile"} hidden={activeSettingsSection !== "profile"}>
            <ProfileSettingsSection />
          </div>
          <div id="settings-panel-security" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "security")?.label || "security"} hidden={activeSettingsSection !== "security"}>
            <SecuritySettingsSection active={activeSettingsSection === "security"} />
          </div>
          <div id="settings-panel-region" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "region")?.label || "region"} hidden={activeSettingsSection !== "region"}>
            <RegionSettingsSection />
          </div>
          {preferencesEnabled && (
            <div id="settings-panel-user-preferences" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "user-preferences")?.label || "user-preferences"} hidden={activeSettingsSection !== "user-preferences"}>
              <UserPreferencesSection />
            </div>
          )}

      <div id="settings-panel-appearance" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "appearance")?.label || "appearance"} hidden={activeSettingsSection !== "appearance"}>
      <AppearancePicker appearance={appearance} onChange={handleToggleAppearance} />
      </div>

      <div id="settings-panel-categories" role="region" aria-label={settingsNavigationGroups.flatMap(group => group.items).find(item => item.id === "categories")?.label || "categories"} hidden={activeSettingsSection !== "categories"}>
      <section id="categories" className="workspace-panel settings-section space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <div className="settings-icon"><Layers className="h-4 w-4" /></div>
            <div>
              <h2 className="text-sm font-semibold text-on-surface">{t("settings.categories")}</h2>
              {isDemo && <p className="mt-0.5 text-xs text-text-muted">Read-only in demo</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => { if (categoryTab !== "archived") setNewCategoryKind(categoryTab); setIsAddingCategory(open => !open); }}
            disabled={isDemo || categoriesReadOnly || isLoading}
            className="inline-flex min-h-9 self-start items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition-colors hover:bg-primary-hover sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" /> Add category
          </button>
        </div>

        {isAddingCategory && (
          <form onSubmit={handleAddCategory} className="settings-create-category grid gap-2 rounded-xl border border-border-standard p-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto_auto]">
            <input
              required
              value={newCategoryName}
              onChange={(event) => setNewCategoryName(event.target.value)}
              placeholder="Category name"
              aria-label="New category name"
            />
            <Select
              value={newCategoryKind}
              onChange={(event) => setNewCategoryKind(event.target.value as Category["kind"])}
              aria-label="Category type"
            >
              <option value="income">{t("settings.income")}</option>
              <option value="expense">{t("settings.expense")}</option>
            </Select>
            <button type="submit" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-primary-hover">
              <Check className="h-3.5 w-3.5" /> Save
            </button>
            <button type="button" onClick={() => setIsAddingCategory(false)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-border-standard px-3 text-xs font-semibold text-secondary hover:bg-surface-container-low">
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
          </form>
        )}

        {categoriesLoadError && (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-3 text-xs text-warning sm:flex-row sm:items-center sm:justify-between">
            <span className="sr-only">
              {categoriesLoadMessage}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="min-h-8 shrink-0 rounded-lg border border-warning-border bg-surface-bright px-3 font-semibold text-on-surface transition hover:bg-surface-container-low"
            >
              Retry
            </button>
          </div>
        )}

        <div className="settings-category-tabs" role="group" aria-label="Category group">
          {(["income", "expense", "archived"] as const).map(tab => <button type="button" key={tab} aria-pressed={categoryTab === tab} onClick={() => { setCategoryTab(tab); setEditingCatId(null); }}>{tab === "income" ? "Income" : tab === "expense" ? "Expense" : "Archived"}</button>)}
        </div>
        <input className="workspace-control settings-category-search" aria-label="Search categories" placeholder="Search categories…" value={categoryQuery} onChange={event => setCategoryQuery(event.target.value)} />
        <div className="settings-category-list overflow-hidden rounded-xl">
          {isLoading && !categories.length ?
            <LoadingShape kind="settings" label={t("settings.loadingCategories")} />
          : visibleCategories.map((cat) => {
            const isEditing = editingCatId === cat.id;

            return (
              <div
                key={cat.id}
                className="flex flex-col justify-between gap-3 p-3.5 text-xs sm:flex-row sm:items-center"
              >
                {isEditing ?
                  <div className="flex-1">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Category name"
                      aria-label="Category name" autoFocus
                      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void handleSaveCategory(cat.id); } else if (event.key === "Escape") setEditingCatId(null); }}
                      className="workspace-control px-2.5 py-1.5 text-xs"
                    />
                  </div>
                : <div>
                    <div className="flex items-center gap-2 font-semibold text-on-surface">
                      <span className="settings-category-dot" data-kind={cat.kind} aria-hidden="true" /><span>{cat.name}</span>
                      {categoryTab === "archived" && <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          cat.kind === "income" ?
                            "bg-success-bg text-success"
                          : "bg-danger-bg text-danger"
                        }`}
                      >
                        {cat.kind}
                      </span>}
                      {!cat.is_active && (
                        <span className="rounded bg-surface-container-low px-1.5 py-0.5 text-[10px] text-text-muted">
                          Archived
                        </span>
                      )}
                      {cat.is_default && (
                        <span className="rounded bg-surface-container-low px-1.5 py-0.5 text-[10px] text-text-muted">
                          Default
                        </span>
                      )}
                    </div>
                  </div>
                }

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  {isEditing ?
                    <>
                      <button
                        onClick={() => handleSaveCategory(cat.id)}
                        disabled={isDemo || categoriesReadOnly || isLoading}
                        className="flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-xs font-semibold text-white hover:bg-primary-hover"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                      <button
                        onClick={() => setEditingCatId(null)}
                        className="flex min-h-9 items-center gap-1.5 rounded-lg border border-border-standard px-2.5 text-xs font-semibold text-secondary hover:bg-surface-container-low"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </>
                  : <DropdownMenu>
                      <DropdownMenuTrigger asChild><button type="button" className="settings-icon-action" disabled={isDemo || categoriesReadOnly || isLoading} aria-label={`Actions for ${cat.name}`}><Ellipsis size={18} aria-hidden="true" /></button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="reference-popup">
                        <DropdownMenuItem onSelect={() => { setEditingCatId(cat.id); setEditName(cat.name); }}><Edit2 />Rename</DropdownMenuItem>
                        {cat.is_active ? <DropdownMenuItem onSelect={() => void handleRemoveCategory(cat)}><Trash2 />Remove</DropdownMenuItem>
                          : <DropdownMenuItem onSelect={() => void handleRestoreCategory(cat)}>Restore</DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  }
                </div>
              </div>
            );
          })}
          {!isLoading && visibleCategories.length === 0 && (
            <p className="p-6 text-center text-sm text-text-muted">{t("settings.noCategories")}</p>
          )}
        </div>
      </section>
      </div>

      <input ref={localRecoveryInputRef} type="file" accept="application/json,.json" className="hidden" aria-label="Select a Shop Pro device recovery file" onChange={importLocalRecoveryBundle} />
      {(["exports", "data-tools", "import"] as const).map(id => <div key={id} id={`settings-panel-${id}`} role="region" aria-label={id === "exports" ? "Exports" : id === "import" ? "Import" : "Backup & recovery"} hidden={activeSettingsSection !== id}>
        <RecoveryTools section={id} exportingDevice={isExportingLocalData} restoringDevice={isRestoringLocalData} exportingRecords={isExportingRecords}
          onExportDevice={() => { void exportLocalRecoveryBundle(); }} onRestoreDevice={() => localRecoveryInputRef.current?.click()}
          onImport={() => setShowPaperImport(true)} onExportRecords={format => { void exportEverything(format); }} />
      </div>)}
        </div>
      </div>
    </div></ReferenceControlsContext.Provider>
  );
};
