import type { Transaction } from "../types/ledger";
export interface ProfitEvent {
  legacy_cost_unknown?: boolean;
  revenue_class?: "sale" | "other_income";
  id: string; business_date: string; type: Transaction['type']; category_id: string | null; category_name: string;
  revenue_paisa: number; cogs_paisa: number; material_cost_paisa: number; wastage_paisa: number;
  business_expense_paisa: number; other_paisa: number; adjustment_dir: Transaction['adjustment_dir'];
}
/** Sales accrue when posted. Payments, purchases and ticket pass-through never become profit events. */
export function profitEventsToRecords(events: ProfitEvent[]): Transaction[] {
  const rows: Transaction[] = [];
  for (const event of events) {
    for (const key of ['revenue_paisa','cogs_paisa','material_cost_paisa','wastage_paisa','business_expense_paisa','other_paisa'] as const) {
      if (!Number.isSafeInteger(event[key])) throw new Error('Profit amount exceeds supported precision.');
    }
    const base: Transaction = { legacy_cost_unknown:event.legacy_cost_unknown, revenue_class:event.revenue_class, id: event.id, business_date: event.business_date, type: event.type,
      category_id: event.category_id, category_name: event.category_name, amount_paisa: 0,
      account_id: '', adjustment_dir: event.adjustment_dir, device_entry_time: '', raw_text: event.category_name,
      status: 'active', idempotency_key: event.id, created_by: '', created_by_name: '', created_at: '', updated_at: '' };
    if (event.revenue_paisa) rows.push({ ...base, type: 'income', amount_paisa: event.revenue_paisa });
    for (const [key, name] of [['cogs_paisa','Product cost'],['material_cost_paisa','Materials'],['wastage_paisa','Stock loss'],['business_expense_paisa',event.category_name]] as const) {
      if (event[key]) rows.push({ ...base, id: `${base.id}:${key}`, type: 'expense', category_id: key === 'business_expense_paisa' ? event.category_id : null,
        category_name: name, raw_text: name, amount_paisa: event[key] });
    }
    if (event.other_paisa) rows.push({ ...base, amount_paisa: event.other_paisa });
  }
  return rows;
}

export function calculateSales(records: Transaction[]):number {
 const total=Number(records.filter(row=>row.status==='active'&&row.type==='income'&&row.revenue_class!=='other_income').reduce((sum,row)=>sum+BigInt(row.amount_paisa),0n));
 if(!Number.isSafeInteger(total))throw new Error('Sales exceed supported precision.');return total;
}
