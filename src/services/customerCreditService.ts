import { getSecurityPrincipal, isCurrentSecurityPrincipal } from '../lib/security';
import { formatPaisa } from '../lib/money';
import { cashbookRpc } from './cashbookRpc';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../lib/ledgerRefresh';
import type { CreditCustomer, CreditPostingReceipt, CreditRequest, CustomerDetail, CustomerList } from '../types/customerCredit';

export class CustomerCreditError extends Error {
  constructor(message: string, readonly uncertain: boolean) { super(message); }
}
export function creditAmount(value: string): number {
  if (!/^-?\d+$/.test(value)) throw new Error('The customer amount could not be verified.');
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new Error('The customer amount exceeds supported precision.');
  return amount;
}
export const formatCreditAmount = (value: string) => formatPaisa(creditAmount(value));

function verifyCustomer(customer: CreditCustomer) {
  if (!customer?.id || customer.kind !== 'CUSTOMER' || !Number.isInteger(customer.version)) {
    throw new Error('The customer record could not be verified.');
  }
  for (const value of [customer.dueMinor,customer.advanceMinor,customer.overdueMinor]) {
    if (creditAmount(value)<0) throw new Error('The customer balance could not be verified.');
  }
}
async function principalForCredit() {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal,'customer credit');
  if (!isCurrentSecurityPrincipal(principal)) {
    throw new Error('The active workspace changed. Reopen customer credit before continuing.');
  }
  if (!principal || !['OWNER','MANAGER'].includes(principal.role)) {
    throw new Error('Customer credit requires owner or manager access.');
  }
  return principal;
}
export async function readCustomers(query: object = {}): Promise<CustomerList> {
  const principal = await principalForCredit();
  const { data,error } = await cashbookRpc('customer_credit_read',{ p_query:query });
  const result = data as CustomerList | null;
  if (error) throw new Error(error.message || 'Customers could not be loaded.');
  if (!result || !isCurrentSecurityPrincipal(principal) || result.organizationId!==principal.organizationId ||
      !Array.isArray(result.rows) || typeof result.revision!=='string' || !result.summary || (result.hasMore && !result.cursor)) {
    throw new Error('The customer list could not be verified.');
  }
  result.rows.forEach(verifyCustomer);
  for (const amount of [result.summary.dueMinor,result.summary.advanceMinor,result.summary.overdueMinor]) creditAmount(amount);
  return result;
}
export async function readCustomer(customerId: string, query: object = {}): Promise<CustomerDetail> {
  const principal = await principalForCredit();
  const { data,error } = await cashbookRpc('customer_credit_read',{ p_query:{ ...query,customerId } });
  const result = data as CustomerDetail | null;
  if (error) throw new Error(error.message || 'The customer statement could not be loaded.');
  if (!result || !isCurrentSecurityPrincipal(principal) || result.organizationId!==principal.organizationId ||
      result.contact?.id!==customerId || typeof result.revision!=='string' || !Array.isArray(result.history) || (result.hasMore && !result.cursor)) {
    throw new Error('The customer statement could not be verified.');
  }
  verifyCustomer(result.contact);
  for (const row of result.history) {
    for (const amount of [row.amountMinor,row.remainingMinor,row.runningMinor]) creditAmount(amount);
  }
  return result;
}
export async function postCustomerCredit(operation: string, request: CreditRequest): Promise<CreditPostingReceipt> {
  let principal;
  try { principal = await principalForCredit(); }
  catch (error) { throw new CustomerCreditError(error instanceof Error ? error.message : 'Connect to record customer credit.',false); }
  const { data,error } = await cashbookRpc('customer_credit_write',{
    p_operation:operation,p_action:request.action,p_data:request.data,
  });
  if (error) {
    const certain = /^(?:[0-9A-Z]{5})$/.test(error.code || '');
    throw new CustomerCreditError(error.message || 'The posting could not be confirmed. Retry with the same reference.',!certain);
  }
  const receipt = data as CreditPostingReceipt | null;
  if (!receipt || receipt.operation!==operation || !isCurrentSecurityPrincipal(principal) || receipt.organizationId!==principal.organizationId) {
    throw new CustomerCreditError('The posting acknowledgement could not be verified. Retry to check the same posting.',true);
  }
  try { verifyCustomer(receipt.customer); }
  catch { throw new CustomerCreditError('The posted customer balance could not be verified. Retry to check the same posting.',true); }
  window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
  return receipt;
}
