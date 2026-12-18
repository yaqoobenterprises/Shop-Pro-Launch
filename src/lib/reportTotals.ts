import type { Transaction } from '../types/ledger';
import { addMinorUnits, positiveMinorUnits } from './checkedMoney';

/** Active cashbook operating result; capital and drawings remain separate. */
export const calculateReportTotals = (transactions: readonly (Pick<Transaction, 'status' | 'type' | 'amount_paisa' | 'adjustment_dir'> & Partial<Pick<Transaction, 'source_kind'>>)[]) => {
  const creditTotals: { credit_sales_paisa?: number; customer_receipts_paisa?: number; credit_bills_paisa?: number; supplier_payments_paisa?: number; loan_lent_paisa?: number; loan_borrowed_paisa?: number; asset_purchase_paisa?: number } = {};
  return transactions.reduce((totals, transaction) => {
    if (transaction.status !== 'active') return totals;
    const amount = positiveMinorUnits(transaction.amount_paisa);
    if (transaction.source_kind === 'credit_sale') totals.credit_sales_paisa = addMinorUnits(totals.credit_sales_paisa ?? 0, amount);
    if (transaction.source_kind === 'credit_bill' && transaction.type==='expense') totals.credit_bills_paisa = addMinorUnits(totals.credit_bills_paisa ?? 0, amount);
    totals.transaction_count += 1;
    switch (transaction.type) {
      case 'income':
        totals.income_paisa = addMinorUnits(totals.income_paisa, amount);
        totals.net_profit_paisa = addMinorUnits(totals.net_profit_paisa, amount);
        break;
      case 'expense':
        totals.expense_paisa = addMinorUnits(totals.expense_paisa, amount);
        totals.net_profit_paisa = addMinorUnits(totals.net_profit_paisa, -amount);
        break;
      case 'customer_receipt':
        totals.customer_receipts_paisa = addMinorUnits(totals.customer_receipts_paisa ?? 0, amount);
        break;
      case 'supplier_payment':
        totals.supplier_payments_paisa = addMinorUnits(totals.supplier_payments_paisa ?? 0, amount);
        break;
      case 'loan_lent':
        totals.loan_lent_paisa = addMinorUnits(totals.loan_lent_paisa ?? 0, amount);
        break;
      case 'loan_borrowed':
        totals.loan_borrowed_paisa = addMinorUnits(totals.loan_borrowed_paisa ?? 0, amount);
        break;
      case 'capital_in':
        totals.capital_in_paisa = addMinorUnits(totals.capital_in_paisa, amount);
        break;
      case 'withdrawal':
        totals.withdrawal_paisa = addMinorUnits(totals.withdrawal_paisa, amount);
        break;
      case 'asset_purchase':
        totals.asset_purchase_paisa = addMinorUnits(totals.asset_purchase_paisa ?? 0, amount);
        break;
      case 'adjustment':
        if (transaction.adjustment_dir === 'in') totals.adjustment_in_paisa = addMinorUnits(totals.adjustment_in_paisa, amount);
        else if (transaction.adjustment_dir === 'out') totals.adjustment_out_paisa = addMinorUnits(totals.adjustment_out_paisa, amount);
        else throw new Error('Adjustment direction could not be verified.');
        break;
      default: throw new Error('Transaction type could not be verified.');
    }
    return totals;
  }, {
    income_paisa: 0, expense_paisa: 0, net_profit_paisa: 0, capital_in_paisa: 0,
    withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 0,
    ...creditTotals,
  });
};
