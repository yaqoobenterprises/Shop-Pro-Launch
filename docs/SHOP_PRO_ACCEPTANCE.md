> Superseded scope: the owner requested original Shop Pro plus Inventory only, including the original colours, animations and theme. See [current specification](SHOP_PRO_INVENTORY.md). Earlier full-accounting decisions below are historical.

# Yaqoob Enterprises owner acceptance

Use an **isolated test shop/database**, never the live books or the unrelated existing project. This is a proposed owner walkthrough, not a record that the owner has accepted it. All amounts below are PKR; tax is disabled. Keep receipts, report exports and a result for each step. See [release gates](SHOP_PRO_RELEASE.md).

The shared automated scenario in `scripts/verify_trading_day.mjs` asserts the exact closing figures below. It runs in the PostgreSQL regression suite and real isolated Auth/PostgREST CI, including the live-shaped migration rehearsal. A passing automated scenario supplements the owner's workflow and opening-balance review.

## Prepare one representative day

Create test paper (sheet), stamp paper (sheet), photocopying and typing services, a customer, a supplier, a ticket provider and a separate job customer. Paper and stamp paper are inventory; photocopying and typing are services. Set cash and bank as separate payment accounts.

Review these openings before activating only the isolated shop:

| Opening | Amount / quantity |
| --- | --- |
| Cash | 10,000 |
| Bank | 20,000 |
| Paper | 100 sheets at 10 each = 1,000 |
| Stamp paper | 10 sheets at 500 each = 5,000 |
| Customer opening receivable | 1,000 |
| Supplier opening payable | 2,000 |
| Equipment carrying amount | 30,000 |
| Loan principal owed | 10,000 |
| Opening equity, derived and reviewed | 55,000 |

Assets are 67,000, liabilities 12,000 and equity 55,000. Ensure balances/stock/loans are entered once through the supported opening workflow. Do not also record these amounts as current sales, expenses or cash receipts.

## Enter the day in order

Use one open business date. Require a receipt after each posting and retain its document number.

| Step | Action | Expected effect |
| --- | --- | --- |
| 1 | Receive 100 paper sheets at 12 each; pay cash 400, owe supplier 800 | Paper 200 sheets / 2,200 value; average cost 11. Cash -400; AP +800. |
| 2 | Walk-in bill: sell 10 blank paper sheets at 15 and 20 photocopies at 5; collect cash 250 | Sale 250; paper -10 / cost 110. A customer profile is optional. |
| 3 | Named customer bill: one stamp paper at 600 plus typing 400; receive cash 600 | Sale 1,000; AR +400; stamp stock -1 / cost 500. Goods and service remain separate lines. |
| 4 | Collect cash 200 against step 3's invoice | That invoice owes 200. No additional revenue. Leave opening AR 1,000 untouched. |
| 5 | Pay cash 300 against step 1's supplier bill | That bill owes 500. Leave opening AP 2,000 untouched. No additional purchase/expense. |
| 6 | Create an open job for another customer; receive cash deposit 500 | Customer advance liability 500; no sale/revenue yet. |
| 7 | Paid ticket booking: provider share 2,700, own fee 300; collect cash 3,000 | Revenue only 300; provider payable 2,700. |
| 8 | Settle that ticket provider from cash 2,700 | Provider payable zero; no second expense. |
| 9 | Pay electricity expense 100 from cash | Expense 100. |
| 10 | Owner withdraws cash 200 | Drawings 200; no operating expense. |
| 11 | Repay loan principal 1,000 plus interest 100 from cash | Principal owed 9,000; interest expense 100. |
| 12 | Return one of the blank paper sheets sold in step 2; refund cash 15 | Source-linked credit 15; stock +1 at original cost 11. |
| 13 | Record 20 paper sheets used for the photocopies | Paper-use expense 220. Exclude the blank sheets sold and any customer-provided paper. |
| 14 | Review physical cash and bank statement | Expected cash 9,735; bank 20,000. Explain a difference; do not overwrite book balances. |

## Check the result

| Control | Expected closing value |
| --- | --- |
| Cash / bank | 9,735 / 20,000 |
| Paper quantity / value | 171 sheets / 1,881 |
| Stamp paper quantity / value | 9 sheets / 4,500 |
| Total inventory | 6,381 |
| Customer receivables | 1,200 = opening 1,000 + unpaid bill 200 |
| Supplier payables | 2,500 = opening 2,000 + unpaid bill 500 |
| Customer job deposit liability | 500 |
| Ticket provider liability | 0 |
| Loan / equipment | 9,000 / 30,000 |
| Net revenue | 1,535 |
| Cost of goods sold | 599 |
| Paper use / electricity / interest | 220 / 100 / 100 |
| Profit | 516 |
| Total assets | 67,316 |
| Total liabilities / closing equity | 12,000 / 55,316 |

The trial balance must balance, and stock, AR/AP, payment accounts and general-ledger controls must reconcile. Profit is 516 after the paper use is recorded. The loan principal, supplier payment, job deposit, ticket provider money and owner withdrawal must not inflate revenue/expenses. No depreciation is entered in this example.

## Check daily usability and protections

- On desktop and phone, add a new credit customer without losing bill lines; use keyboard labels, back navigation and a printed receipt/statement. Confirm the wording/rates suit the real counter workflow.
- Save a draft offline. Confirm official money/stock is unchanged; reconnect, review and post once. Simulate a lost response in the test environment and resolve the same operation before copying/re-entering it.
- With separate test identities, verify cashier/manager limits, owner MFA, removed-member denial and private chat access. Do not invite real people or send messages as part of this walkthrough.
- In separate disposable cases, verify insufficient stock/cash, duplicate clicks, partial returns, customer/supplier advances, job delivery/deposit use, ticket refunds, corrected openings/debt waivers, bank CSV comparison and audited reversal/period-lock behavior. These cases change balances; keep them separate from the table above.
- Update toner approximately; confirm there is no per-print toner requirement. Check pending daily paper use, low stock, overdue versus undated credit, and unresolved device drafts.
- After resolving the day's checks, close the test month; verify a blocked backdated posting and owner reopening with a reason. Export statements/reports and review source/as-of/completeness metadata.

Record the exact commit, environment/project, business date, participants, pass/fail evidence and unresolved issues. Owner acceptance of this walkthrough is separate from approval to deploy or activate live books.
