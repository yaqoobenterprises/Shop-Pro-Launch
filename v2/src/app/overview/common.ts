import type { CSSProperties } from "react";
import type { overviewReport } from "../../engine/daily-reports";
import { dateLabel } from "../daily/shared";

/** What the Overview cards share: the report they all read, and how they write a date, a bar and a count. */
export type Report = ReturnType<typeof overviewReport>;
export type Due = Report["collect"][number];
export const dayMonth = (d: string) => dateLabel(d).split(" ").slice(0, 2).join(" ");
export const share = (part: number, total: number) =>
  ({ width: `${total > 0 ? Math.max(0, Math.min(1, part / total)) * 100 : 0}%` }) as CSSProperties;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
