import React from "react";
import { Skeleton } from "../ui/skeleton";
export function WorkspaceSkeleton() {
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
