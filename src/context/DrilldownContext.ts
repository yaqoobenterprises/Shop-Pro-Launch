import { createContext, useContext } from "react";
export type Drilldown = { view: "sales" | "reports"; accountId?: string; type?: "income" | "expense" | "all"; fromDate?: string; toDate?: string };
export const DrilldownContext = createContext<{ request: Drilldown | null; open: (request: Drilldown) => void } | null>(null);
export const useDrilldown = () => useContext(DrilldownContext);
