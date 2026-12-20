import { Chart, type ChartRow } from "./BarChart";
export function LineChart(props: { rows: ChartRow[]; label?: string }) {
  return <Chart {...props} mode="line" />;
}
