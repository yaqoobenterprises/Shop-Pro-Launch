import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(readFileSync(0, 'utf8'));
const apiUrl = status.API_URL ?? status.API?.PROJECT_URL;
const publicKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
assert.equal(new URL(apiUrl).hostname, '127.0.0.1');
assert.ok(publicKey, 'The isolated Supabase API must provide a public key');

function expectData({ data, error }) {
  assert.equal(error, null, error?.message);
  return data;
}

function createTestClient() {
  return createClient(apiUrl, publicKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function signInOwner(name) {
  const client = createTestClient();
  const credentials = { email: `${name}.${randomUUID()}@example.com`, password: `Aa5!${randomUUID()}` };
  expectData(await client.auth.signUp({ ...credentials, options: { data: { shop_name: name } } }));
  expectData(await client.auth.signOut());
  const { user, session } = expectData(await client.auth.signInWithPassword(credentials));
  assert.ok(session?.access_token);
  const profile = expectData(await client.from('profiles').select('organization_id,role').eq('id', user.id).single());
  assert.equal(profile.role, 'OWNER');
  assert.ok(profile.organization_id);
  assert.deepEqual(expectData(await client.rpc('cashbook_workspace')), [{
    organization_id: profile.organization_id, organization_role: 'OWNER',
  }]);
  return { client, userId: user.id, shop: profile.organization_id };
}

const { client, shop, userId } = await signInOwner('inventory-ci');
const other = await signInOwner('isolated-shop-ci');
assert.notEqual(other.shop, shop);

const account = expectData(await client.from('payment_accounts').select('id').eq('organization_id', shop).eq('is_default', true).single()).id;
const item = randomUUID();
const service = randomUUID();
const customer = randomUUID();
const vendor = randomUUID();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const rpc = async (name, fields) => expectData(await client.rpc(name, { target_shop: shop, ...fields }));

const draft = expectData(await client.from('transaction_drafts').insert({
  organization_id: shop, type: 'income', amount_paisa: 1000, business_date: day,
  raw_text: 'Counter service', note: 'Counter service', created_by: userId,
  created_by_name: 'Inventory CI', idempotency_key: randomUUID(),
}).select('id').single());
expectData(await client.rpc('post_transaction_draft', { draft_id: draft.id, selected_account_id: account }));

function saveItem(id, kind, name, recipe = []) {
  return rpc('save_inventory_item', { item_key: id, item_kind: kind, item_name: name, item_unit: 'unit', recipe });
}

function postDocument(kind, lines, fields = {}) {
  return rpc('record_inventory_document', {
    document_key: randomUUID(), payload: { kind, business_date: day, lines, ...fields },
  });
}

function line(item_id, quantity, unit_price_paisa) {
  return { item_id, quantity, unit_price_paisa };
}

async function stock(quantity, value) {
  const row = expectData(await client.from('inventory_items').select('quantity,value_paisa').eq('id', item).single());
  assert.equal(Number(row.quantity), quantity);
  assert.equal(row.value_paisa, value);
}

async function documentAmounts(id, expected) {
  const row = expectData(await client.from('inventory_document_balances').select('paid_paisa,due_paisa,cogs_paisa').eq('id', id).single());
  assert.deepEqual(row, expected);
}

await saveItem(item, 'stock', 'Paper');
await saveItem(service, 'service', 'Printing', [{ item_id: item, quantity: '1.5' }]);
await rpc('save_inventory_party', { party_key: customer, party_kind: 'customer', party_name: 'Sample customer' });
await rpc('save_inventory_party', { party_key: vendor, party_kind: 'vendor', party_name: 'Sample vendor' });
// Catalog reads need the same exact-count contract as detail history. Exercise
// every selected shape against PostgREST rather than relying on mocked builders.
for (const [table, columns, expected] of [
  ['inventory_items', 'id,kind,name,unit,quantity::text,value_paisa', 2],
  ['inventory_components', 'id,service_id,item_id,quantity::text', 1],
  ['inventory_parties', 'id,kind,name', 2],
]) {
  const catalog = await client.from(table).select(columns, { count: 'exact' }).eq('organization_id', shop).order('id').range(0, 499);
  assert.equal(expectData(catalog).length, expected);
  assert.equal(catalog.count, expected);
  const denied = await other.client.from(table).select(columns, { count: 'exact' }).eq('organization_id', shop);
  assert.deepEqual(expectData(denied), []);
  assert.equal(denied.count, 0);
}
const activeAccounts = await client.from('payment_accounts').select('id,name', { count: 'exact' })
  .eq('organization_id', shop).eq('is_active', true).order('id').range(0, 499);
assert.ok(expectData(activeAccounts).some(row => row.id === account));
assert.equal(activeAccounts.count, activeAccounts.data.length);
await postDocument('opening', [line(item, '10', 100)]);
const bill = await postDocument('purchase', [line(item, '10', 200)], { party_id: vendor, paid_paisa: 500, account_id: account });
const sale = await postDocument('sale', [line(item, '2', 300), line(service, '4', 400)], { party_id: customer });
await stock(12, 1800);
await documentAmounts(bill, { paid_paisa: 500, due_paisa: 1500, cogs_paisa: 0 });
await documentAmounts(sale, { paid_paisa: 0, due_paisa: 2200, cogs_paisa: 1200 });

const receipt = {
  payment_key: randomUUID(), target_document: sale, target_account: account, paid_on: day, paid_amount: 700,
};
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
await documentAmounts(sale, { paid_paisa: 700, due_paisa: 1500, cogs_paisa: 1200 });

// Match the application's document-scoped embedded query, including exact counts.
const detailMovements = await client.from('inventory_movements')
  .select('id,line_id,item_id,quantity_change::text,value_change_paisa,reverses_movement_id,inventory_lines!inner(document_id)', { count: 'exact' })
  .eq('organization_id', shop).eq('inventory_lines.document_id', sale).order('id').range(0,499);
assert.equal(expectData(detailMovements).length, 2);
assert.equal(detailMovements.count, 2);
const privateDetail = await other.client.from('inventory_movements')
  .select('id,inventory_lines!inner(document_id)', { count: 'exact' }).eq('inventory_lines.document_id',sale);
assert.deepEqual(expectData(privateDetail), []);
assert.equal(privateDetail.count, 0);

const funds = expectData(await client.from('payment_accounts').select('balance_paisa').eq('id', account).single());
const movements = expectData(await client.from('account_ledger_entries').select('amount_paisa').eq('account_id', account));
assert.deepEqual(movements.map(row => row.amount_paisa).sort((a, b) => a - b), [-500, 700, 1000]);
assert.equal(funds.balance_paisa, 1200);
assert.equal(funds.balance_paisa, movements.reduce((total, row) => total + row.amount_paisa, 0));

assert.deepEqual(expectData(await other.client.from('inventory_items').select('id').eq('id', item)), []);
assert.deepEqual(expectData(await other.client.from('inventory_document_balances').select('id').eq('id', sale)), []);
const denied = await other.client.rpc('record_inventory_payment', { target_shop: shop, ...receipt });
assert.equal(denied.error?.code, '42501');

const filters = { startDate: day, endDate: day, status: 'active' };
const initial = expectData(await client.rpc('cashbook_read_report', { p_filters: filters }));
const batch = expectData(await client.rpc('prepare_paper_register', {
  p_account: account, p_rows: [{ date: day, type: 'expense', amountPaisa: 199, description: 'Synthetic supplies' }],
}));
const commit = () => client.rpc('commit_paper_register', { p_batch: batch.id, p_expected: 0 });
assert.equal(expectData(await commit()).posted, 1);
assert.equal(expectData(await commit()).posted, 1);
assert.equal((await client.rpc('cashbook_read_page',{ p_filters: filters, p_revision: initial.revision })).error?.code, 'PT409');
const report = expectData(await client.rpc('cashbook_read_report',{ p_filters: filters }));
assert.equal(report.organizationId, shop);
assert.equal(report.report.totals.net_profit_paisa, 801);
const statement = expectData(await client.rpc('cashbook_account_statement',{ p_account: account, p_revision: report.revision }));
assert.equal(statement.balancePaisa, 1001);
assert.equal(statement.movementTotal, '1001');

// Actual PostgREST races use one durable transfer identity, not fresh retry IDs.
const bank = expectData(await client.from('payment_accounts').insert({
  organization_id: shop, name: 'Synthetic transfer bank', type: 'BANK', opening_balance: 0,
}).select('id').single()).id;
const transferId = randomUUID();
const transferData = { id: transferId, idempotency_key: transferId, organization_id: shop,
  from_account_id: account, to_account_id: bank, amount: 12.05, date: day, created_by: userId };
const transferPost = () => client.from('account_transfers').upsert(transferData, { onConflict: 'id', ignoreDuplicates: true }).select('id');
const transferReplies = await Promise.all([transferPost(), transferPost()]);
assert.equal(transferReplies.flatMap(expectData).length, 1);
const transferLegs = expectData(await client.from('account_ledger_entries').select('account_id,amount_paisa').eq('transfer_id', transferId).order('amount_paisa'));
assert.deepEqual(transferLegs, [{ account_id: account, amount_paisa: -1205 }, { account_id: bank, amount_paisa: 1205 }]);
assert.deepEqual(expectData(await client.rpc('cashbook_read_report', { p_filters: filters })).report.totals, report.report.totals);

// New credit source paths must reconcile through real Auth/RLS and report RPCs.
const credit = async (p_action, p_data, p_operation = randomUUID()) => expectData(await client.rpc('customer_credit_write', { p_action, p_data, p_operation }));
const contact = (await credit('CREATE', { name: 'Synthetic credit customer' })).customer;
const saleOperation = randomUUID(), paymentOperation = randomUUID();
const saleData = { customerId: contact.id, amountMinor: '5000', date: day };
const creditSale = await credit('SALE', saleData, saleOperation);
assert.deepEqual(await credit('SALE', saleData, saleOperation), creditSale);
const paymentData = { customerId: contact.id, amountMinor: '2000', accountId: account, date: day };
const paymentReplies = await Promise.all([credit('RECEIVE', paymentData, paymentOperation), credit('RECEIVE', paymentData, paymentOperation)]);
assert.deepEqual(paymentReplies[0], paymentReplies[1]);
const creditFilters = { ...filters, searchQuery: contact.name };
const creditReport = expectData(await client.rpc('cashbook_read_report', { p_filters: creditFilters }));
assert.equal(creditReport.report.totals.income_paisa, 5000);
assert.equal(creditReport.report.totals.customer_receipts_paisa, 2000);
const creditRows = expectData(await client.rpc('cashbook_read_page', { p_filters: creditFilters, p_revision: creditReport.revision })).records;
assert.equal(creditRows.length, 2);
assert.equal(creditRows.filter(row => row.type === 'income').reduce((sum, row) => sum + row.amount_paisa, 0), 5000);
assert.equal(creditRows.filter(row => row.type === 'customer_receipt').reduce((sum, row) => sum + row.amount_paisa, 0), 2000);
assert.equal((await other.client.rpc('customer_credit_read', { p_query: { customerId: contact.id } })).error?.code, 'P0001');
assert.equal((await other.client.rpc('customer_credit_write', { p_action: 'RECEIVE', p_data: paymentData, p_operation: randomUUID() })).error?.code, 'P0001');
const reconciledAccounts = expectData(await client.from('payment_accounts').select('id,balance_paisa').eq('organization_id', shop));
const allMovements = expectData(await client.from('account_ledger_entries').select('account_id,amount_paisa').eq('organization_id', shop));
for (const entry of reconciledAccounts) assert.equal(entry.balance_paisa, allMovements.filter(row => row.account_id === entry.id).reduce((sum, row) => sum + row.amount_paisa, 0));
assert.equal(reconciledAccounts.reduce((sum, row) => sum + row.balance_paisa, 0), 3001);

// Real API verification of supplier posting and cash settlement.
const supplierPost = async (p_action,p_data,p_operation=randomUUID()) => expectData(await client.rpc('supplier_credit_write',{p_action,p_data,p_operation}));
const supplier = (await supplierPost('CREATE',{name:'Synthetic payable account'})).supplier;
const beforeSupplier = expectData(await client.from('payment_accounts').select('balance_paisa').eq('id',bank).single()).balance_paisa;
const payable = await supplierPost('BILL',{supplierId:supplier.id,classification:'OPERATING_EXPENSE',amountMinor:'5000',date:day});
assert.equal(payable.supplier.dueMinor,'5000');
const payOp=randomUUID(), payData={supplierId:supplier.id,amountMinor:'1000',accountId:bank,date:day};
const payReplies=await Promise.all([supplierPost('PAY',payData,payOp),supplierPost('PAY',payData,payOp)]);
assert.deepEqual(payReplies[0],payReplies[1]);
assert.equal(payReplies[0].supplier.dueMinor,'4000');
const supplierReport=expectData(await client.rpc('cashbook_read_report',{p_filters:{...filters,searchQuery:supplier.name}}));
assert.equal(supplierReport.report.totals.expense_paisa,5000);
assert.equal(supplierReport.report.totals.supplier_payments_paisa,1000);
assert.equal(supplierReport.report.totals.net_profit_paisa,-5000);
assert.equal(expectData(await client.from('payment_accounts').select('balance_paisa').eq('id',bank).single()).balance_paisa,beforeSupplier-1000);
assert.ok((await other.client.rpc('supplier_credit_write',{p_action:'PAY',p_data:payData,p_operation:randomUUID()})).error);
// The new read-only ledger RPC must agree with the authoritative money and party balances.
const ledgerRead = async (p_query) => expectData(await client.rpc('simple_account_ledger',{p_query}));
const codes = (await ledgerRead({mode:'catalog'})).accounts;
const customerCode = codes.find(item=>item.sourceId===contact.id).accountNumber;
const payableCode = codes.find(item=>item.sourceId===supplier.id).accountNumber;
assert.equal((await ledgerRead({mode:'ledger',accountNumber:customerCode})).closingMinor,'3000');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:payableCode})).closingMinor,'-4000');
const moneyLedger = await ledgerRead({mode:'ledger',accountNumber:'1010'});
assert.equal(moneyLedger.closingMinor,'2001');
assert.ok(moneyLedger.rows.some(row=>row.sourceId===transferId && row.debitMinor==='1205' && row.creditMinor==='1205'));
const otherLedgerCodes=expectData(await other.client.rpc('simple_account_ledger',{p_query:{mode:'catalog',search:contact.id}}));
assert.deepEqual(otherLedgerCodes.accounts,[]);
// Direct advances of loan principal stay outside P&L and reconcile to both cash and party ledgers.
const loanCustomer=(await credit('CREATE',{name:'Synthetic cash lent'})).customer;
const loanSupplier=(await supplierPost('CREATE',{name:'Synthetic cash borrowed'})).supplier;
const loanCode=(await ledgerRead({mode:'catalog',search:loanCustomer.id})).accounts[0].accountNumber;
const borrowingCode=(await ledgerRead({mode:'catalog',search:loanSupplier.id})).accounts[0].accountNumber;
const lentDetails={customerId:loanCustomer.id,accountId:account,amountMinor:'500',date:day};
const lendingOperation=randomUUID();
const loanReceipts=await Promise.all([credit('LEND',lentDetails,lendingOperation),credit('LEND',lentDetails,lendingOperation)]);
assert.deepEqual(loanReceipts[0],loanReceipts[1]);
assert.equal((await ledgerRead({mode:'ledger',accountNumber:loanCode})).closingMinor,'500');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:'1010'})).closingMinor,'1501');
const loanReport=expectData(await client.rpc('cashbook_read_report',{p_filters:{...filters,searchQuery:loanCustomer.name}}));
assert.equal(loanReport.report.totals.loan_lent_paisa,500);
assert.equal(loanReport.report.totals.net_profit_paisa,0);
assert.equal((await credit('RECEIVE',lentDetails)).customer.dueMinor,'0');
const borrowedDetails={supplierId:loanSupplier.id,accountId:bank,amountMinor:'700',date:day};
const borrowedReceipt=await supplierPost('BORROW',borrowedDetails);
assert.equal((await ledgerRead({mode:'ledger',accountNumber:borrowingCode})).closingMinor,'-700');
const borrowingReport=expectData(await client.rpc('cashbook_read_report',{p_filters:{...filters,searchQuery:loanSupplier.name}}));
assert.equal(borrowingReport.report.totals.loan_borrowed_paisa,700);
assert.equal(borrowingReport.report.totals.net_profit_paisa,0);
assert.equal((await supplierPost('VOID_DOCUMENT',{supplierId:loanSupplier.id,entryId:borrowedReceipt.documentId,reason:'Synthetic cancellation'})).supplier.dueMinor,'0');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:'1010'})).closingMinor,'2001');
// Category corrections change the chart allocation, not the cash movement.
const [firstCategory,secondCategory]=expectData(await client.from('categories').select('id')
  .eq('organization_id',shop).eq('kind','income').eq('is_active',true).order('id').limit(2));
const firstCategoryCode=(await ledgerRead({mode:'catalog',search:firstCategory.id})).accounts[0].accountNumber;
const secondCategoryCode=(await ledgerRead({mode:'catalog',search:secondCategory.id})).accounts[0].accountNumber;
assert.match(firstCategoryCode,/^4200-/);
const categoryDraft=expectData(await client.from('transaction_drafts').insert({
  organization_id:shop,type:'income',amount_paisa:12345,category_id:firstCategory.id,business_date:day,
  raw_text:'Category reconciliation',created_by:userId,created_by_name:'Inventory CI',idempotency_key:randomUUID(),
}).select('id').single());
const categorized=expectData(await client.rpc('post_transaction_draft',{draft_id:categoryDraft.id,selected_account_id:account}));
assert.equal((await ledgerRead({mode:'ledger',accountNumber:firstCategoryCode})).closingMinor,'-12345');
expectData(await client.from('transactions').update({category_id:secondCategory.id}).eq('id',categorized.id).select('id').single());
assert.equal((await ledgerRead({mode:'ledger',accountNumber:firstCategoryCode})).closingMinor,'0');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:secondCategoryCode})).closingMinor,'-12345');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:'1010'})).closingMinor,'14346');
const statements=expectData(await client.rpc('shop_financial_statements',{p_query:{from:day,to:day}}));
assert.equal(statements.organizationId,shop);
assert.equal(statements.trial.debitMinor,statements.trial.creditMinor);
assert.equal(statements.trial.closingMinor,'0');
const position=statements.position;
assert.equal(BigInt(position.assetMinor),BigInt(position.liabilityMinor)+BigInt(position.equityMinor)
  +BigInt(position.retainedResultMinor)+BigInt(position.reviewMinor));
assert.equal(statements.accounts.find(item=>item.accountNumber===secondCategoryCode).closingMinor,'-12345');
const otherStatements=expectData(await other.client.rpc('shop_financial_statements',{p_query:{from:day,to:day}}));
assert.equal(otherStatements.organizationId,other.shop);
assert.equal(otherStatements.trial.debitMinor,'0');
const peoplePost=async(p_action,p_data,p_operation=randomUUID())=>expectData(await client.rpc('people_write',{p_action,p_data,p_operation}));
const legacyPerson=expectData(await client.rpc('people_read',{p_query:{personId:contact.id}})).person;
assert.equal(legacyPerson.id,contact.id);
assert.equal(legacyPerson.receivable.id,contact.id);
const participant=(await peoplePost('CREATE',{name:'Synthetic dual-role person'})).person;
const principalSale={personId:participant.id,amountMinor:'300000',date:day};
const personOperation=randomUUID();
const personSales=await Promise.all([peoplePost('SALE',principalSale,personOperation),peoplePost('SALE',principalSale,personOperation)]);
assert.deepEqual(personSales[0],personSales[1]);
const acquisition={personId:participant.id,classification:'FIXED_ASSET',amountMinor:'12000',paidMinor:'2000',date:day,accountId:account};
const acquired=await peoplePost('BILL',acquisition);
assert.equal(acquired.supplier.dueMinor,'10000');
assert.equal((await ledgerRead({mode:'ledger',accountNumber:'1500'})).closingMinor,'12000');
const person=expectData(await client.rpc('people_read',{p_query:{personId:participant.id}})).person;
assert.equal(person.receivable.dueMinor,'300000');
assert.equal(person.payable.dueMinor,'10000');
assert.equal((await other.client.rpc('people_read',{p_query:{personId:participant.id}})).error?.code,'P0001');
const assetReport=expectData(await client.rpc('cashbook_read_report',{p_filters:{...filters,searchQuery:participant.name}}));
assert.equal(assetReport.report.totals.asset_purchase_paisa,12000);
assert.equal(assetReport.report.totals.expense_paisa,0);
assert.equal(assetReport.report.totals.credit_bills_paisa,0);
await peoplePost('VOID_DOCUMENT',{personId:person.id,side:'vendor',entryId:acquired.documentId,reason:'Synthetic duplicate'});
assert.equal((await ledgerRead({mode:'ledger',accountNumber:'1500'})).closingMinor,'0');
const afterVoid=expectData(await client.rpc('people_read',{p_query:{personId:person.id}})).person;
assert.equal(afterVoid.receivable.dueMinor,'300000');
assert.equal(afterVoid.payable.dueMinor,'0');
assert.equal(afterVoid.payable.advanceMinor,'2000');
const personHistory=expectData(await client.rpc('people_statement',{p_query:{personId:person.id}}));
assert.equal(personHistory.rows[0].receivableMinor,'300000');
assert.equal(personHistory.rows[0].payableMinor,'-2000');
assert.ok(personHistory.rows.some(row=>row.side==='receivable'));
assert.ok(personHistory.rows.some(row=>row.side==='payable'));
const beforeEnrollment = expectData(await other.client.auth.getSession()).session;
assert.ok(beforeEnrollment?.access_token);
const factor = expectData(await other.client.auth.mfa.enroll({ factorType: 'totp' }));
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytes = [];
let remainder = 0, bits = 0;
for (const character of factor.totp.secret.toUpperCase().replace(/=+$/, '')) {
  remainder = (remainder << 5) | alphabet.indexOf(character);
  bits += 5;
  if (bits >= 8) { bytes.push((remainder >>> (bits - 8)) & 255); bits -= 8; }
}
const step = Buffer.alloc(8);
step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
const signature = createHmac('sha1',Buffer.from(bytes)).update(step).digest();
const offset = signature.at(-1) & 15;
const code = ((signature.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6,'0');
expectData(await other.client.auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
assert.equal(expectData(await other.client.auth.mfa.getAuthenticatorAssuranceLevel()).currentLevel,'aal2');
assert.equal(expectData(await other.client.rpc('cashbook_workspace'))[0].organization_id, other.shop);
const unverified = await fetch(apiUrl + '/rest/v1/rpc/cashbook_workspace', {
  method: 'POST', headers: { apikey: publicKey, Authorization: 'Bearer ' + beforeEnrollment.access_token,
    'Content-Type': 'application/json' }, body: '{}',
});
assert.equal(unverified.status, 200);
assert.deepEqual(await unverified.json(), []);
const unverifiedCredit = await fetch(apiUrl + '/rest/v1/rpc/customer_credit_write', {
  method: 'POST', headers: { apikey: publicKey, Authorization: 'Bearer ' + beforeEnrollment.access_token,
    'Content-Type': 'application/json' }, body: JSON.stringify({ p_operation: randomUUID(), p_action: 'CREATE', p_data: { name: 'MFA denied' } }),
});
assert.equal(unverifiedCredit.status, 403);
const unverifiedStatements=await fetch(apiUrl+'/rest/v1/rpc/shop_financial_statements',{
  method:'POST',headers:{apikey:publicKey,Authorization:'Bearer '+beforeEnrollment.access_token,'Content-Type':'application/json'},
  body:JSON.stringify({p_query:{from:day,to:day}}),
});
assert.equal(unverifiedStatements.status,403);

console.log('Verified sign-in, enrolled MFA, shop isolation, Cash Book posting, stock costing, settlements, paper-register retry, concurrent transfer/credit replay, category correction and financial statement reconciliation.');
