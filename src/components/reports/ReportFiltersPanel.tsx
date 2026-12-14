import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, SlidersHorizontal, RotateCcw } from "lucide-react";
import { Modal } from "../common/Modal";
import { Select } from "../common/Select";
import { DatePicker } from "../common/DatePicker";
import type { Category, TransactionType } from "../../types/ledger";
import { formatDisplayDate } from "../../lib/dates";

export type ReportTypeFilter = "all" | TransactionType;

export interface ReportFilters {
  fromDate: string;
  toDate: string;
  type: ReportTypeFilter;
  categoryId: string;
}

interface ReportFiltersPanelProps {
  filters: ReportFilters;
  categories: Category[];
  today: string;
  isLoading: boolean;
  onApply: (filters: ReportFilters) => void;
}

const types: Array<{ value: ReportTypeFilter; label: string }> = [
  { value: "all", label: "All entry types" },
  { value: "income", label: "Income" },
  { value: "expense", label: "Expenses" },
  { value: "capital_in", label: ENTRY_TYPE_LABELS.capital_in },
  { value: "withdrawal", label: ENTRY_TYPE_LABELS.withdrawal },
  { value: "adjustment", label: ENTRY_TYPE_LABELS.adjustment },
];

const dateDaysAgo = (date: string, days: number): string => {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day));
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
};

export const ReportFiltersPanel: React.FC<ReportFiltersPanelProps> = ({
  filters,
  categories,
  today,
  isLoading,
  onApply,
}) => {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const [fromDate, setFromDate] = useState(filters.fromDate);
  const [toDate, setToDate] = useState(filters.toDate);
  const [typeFilter, setTypeFilter] = useState<ReportTypeFilter>(filters.type);
  const [categoryFilter, setCategoryFilter] = useState(filters.categoryId);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  useEffect(() => {
    setFromDate(filters.fromDate);
    setToDate(filters.toDate);
    setTypeFilter(filters.type);
    setCategoryFilter(filters.categoryId);
  }, [filters]);

  const matchingCategories = categories.filter((category) =>
    typeFilter === "all" ||
    typeFilter === "capital_in" ||
    typeFilter === "withdrawal" ||
    typeFilter === "adjustment" ||
    category.kind === typeFilter,
  );

  const applyRange = (start: string, end: string) => {
    setFromDate(start);
    setToDate(end);
    setFilterError(null);
    onApply({ fromDate: start, toDate: end, type: filters.type, categoryId: filters.categoryId });
  };

  const applyFilters = () => {
    if (!fromDate || !toDate) {
      setFilterError("Choose a start and end date.");
      return;
    }
    if (fromDate > toDate) {
      setFilterError("Start date must be on or before end date.");
      return;
    }
    setFilterError(null);
    onApply({ fromDate, toDate, type: typeFilter, categoryId: categoryFilter });
    setOpen(false);
  };

  const presets = [
    { label: "Last 7 days", short: "7 days", start: dateDaysAgo(today, 6) },
    { label: "Last 30 days", short: "30 days", start: dateDaysAgo(today, 29) },
    { label: "This month", short: "Month", start: `${today.slice(0, 7)}-01` },
    { label: "Year to date", short: "Year", start: yearStart },
  ];
  const openFilters = () => {
    setFromDate(filters.fromDate); setToDate(filters.toDate);
    setTypeFilter(filters.type); setCategoryFilter(filters.categoryId);
    setFilterError(null); setOpen(true);
  };
  return <section className="report-period" aria-label="Report filters">
    <div className="report-period__toolbar">
      <button ref={triggerRef} type="button" className="report-period__range" aria-label={`Change report filters: ${formatDisplayDate(filters.fromDate)} – ${formatDisplayDate(filters.toDate)}`} aria-haspopup="dialog" onClick={openFilters}>
        <CalendarDays size={17} aria-hidden="true" /><span>{formatDisplayDate(filters.fromDate)} – {formatDisplayDate(filters.toDate)}</span><SlidersHorizontal size={16} aria-hidden="true" />
      </button>
      <div className="report-period__presets" role="group" aria-label="Quick date ranges">
        {presets.map(({ label, short, start }) => <button key={label} type="button" aria-label={label} aria-pressed={filters.fromDate === start && filters.toDate === today} disabled={isLoading} onClick={() => applyRange(start, today)}><span>{label}</span><span className="report-period__preset-short">{short}</span></button>)}
      </div>
    </div>
    {(filters.type !== "all" || filters.categoryId !== "all") && <div className="report-period__scope" aria-label="Applied filters">
      {filters.type !== "all" && <span>{types.find(item => item.value === filters.type)?.label}</span>}
      {filters.categoryId !== "all" && <span>{categories.find(item => item.id === filters.categoryId)?.name || "Selected category"}</span>}
    </div>}
    <Modal isOpen={open} onClose={() => setOpen(false)} title="Report filters" maxWidth="md" returnFocusRef={triggerRef}>
      <form className="report-filter-form" onSubmit={event => { event.preventDefault(); applyFilters(); }}>
        <div className="report-filter-form__dates">
          <label className="settings-field"><span>From</span><DatePicker value={fromDate} onChange={setFromDate} ariaLabel="Report start date" max={toDate || today} /></label>
          <label className="settings-field"><span>To</span><DatePicker value={toDate} onChange={setToDate} ariaLabel="Report end date" min={fromDate} max={today} /></label>
        </div>
        <label className="settings-field"><span>Entry type</span><Select aria-label="Entry type" value={typeFilter} onChange={event => { setTypeFilter(event.target.value as ReportTypeFilter); setCategoryFilter("all"); }} className="workspace-control w-full">
          {types.map(item => <option value={item.value} key={item.value}>{item.label}</option>)}
        </Select></label>
        <label className="settings-field"><span>Category</span><Select aria-label="Category" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} disabled={["capital_in", "withdrawal", "adjustment"].includes(typeFilter)} className="workspace-control w-full">
          <option value="all">{["capital_in", "withdrawal", "adjustment"].includes(typeFilter) ? "Not used for this entry type" : "All categories"}</option>
          {matchingCategories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
        </Select></label>
        {filterError && <p role="alert" className="reports-modern__error">{filterError}</p>}
        <footer className="report-filter-form__actions">
          <button type="button" className="button button-ghost" onClick={() => { onApply({ fromDate: `${today.slice(0, 7)}-01`, toDate: today, type: "all", categoryId: "all" }); setOpen(false); }}><RotateCcw size={15} aria-hidden="true" />Reset</button>
          <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={isLoading}>Apply filters</button>
        </footer>
      </form>
    </Modal>
  </section>;
};
