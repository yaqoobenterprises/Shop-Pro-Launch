import type { ReportCategoryBucket } from "../../lib/reportAnalytics";
import { CategoryDonut } from "../charts/CategoryDonut";

export function ReportExpenseChart({ categories }: { categories: ReportCategoryBucket[] }) {
  return <section className="reports-modern__table-panel report-expense-card">
    <div className="reports-modern__section-heading"><h2>Expenses by category</h2></div>
    <CategoryDonut listLabel="Expense amounts by category" items={categories.map(item => ({ key: item.key, label: item.category_name, amountPaisa: item.total_paisa }))} />
  </section>;
}
