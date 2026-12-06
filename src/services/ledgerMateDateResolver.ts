import { resolveLedgerMatePeriods as resolvePeriods } from "../../shared/ledgerMatePeriods.js";

export type LedgerMatePeriodResolution = ReturnType<typeof resolvePeriods>;
export type LedgerMatePeriod = LedgerMatePeriodResolution["periods"][number];
export const resolveLedgerMatePeriods = resolvePeriods;
