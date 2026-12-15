import { LoadingShape } from "./LoadingShape";
import React from "react";
import { Skeleton } from "../ui/skeleton";
import { useDelayedLoading } from "../../hooks/useDelayedLoading";
export function WorkspaceSkeleton({ view }: { view?: string }) {
  const visible = useDelayedLoading(true);
  if (view) return <div style={{ visibility: visible ? "visible" : "hidden" }} className="sp-workspace-page workspace-skeleton" aria-label="Loading workspace" aria-busy="true"><Skeleton className="mb-5 h-8 w-48" />
    {view === "dashboard" || view === "reports" ? <><div className="sp-load-kpi-grid">{Array.from({length: view === "reports" ? 3 : 4}, (_,i) => <div key={i}><Skeleton className="h-4 w-16 mb-4"/><Skeleton className="h-7 w-24"/></div>)}</div><div className="sp-load-overview-grid"><div><LoadingShape kind="chart" label="Loading chart…"/></div><div><LoadingShape kind="donut" label="Loading balances…"/></div></div></>
      : view === "chat" ? <div className="sp-load-overview-grid"><div><LoadingShape kind="settings" label="Loading entry form…"/></div><div><LoadingShape kind="rows" label="Loading activity…"/></div></div>
      : <LoadingShape kind={view === "accounts" ? "accounts" : view === "ai" ? "chat" : view === "settings" ? "settings" : "rows"} label="Loading workspace content…" />}
  </div>;
  return (
    <div className="sp-workspace-page workspace-skeleton" role="status" aria-label="Loading workspace">
      <div aria-hidden="true">
        <Skeleton className="mb-8 h-8 w-48" />
        <div className="workspace-skeleton__sheet">
          <Skeleton className="h-5 w-32" />
          {[1, 2, 3].map(row => (
            <div key={row} className="workspace-skeleton__row">
              <Skeleton className="h-10 w-10 rounded-xl" />
              <div><Skeleton className="h-3 w-32" /><Skeleton className="mt-3 h-3 w-20" /></div>
              <Skeleton className="ml-auto h-5 w-20" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading workspace</span>
    </div>
  );
}
