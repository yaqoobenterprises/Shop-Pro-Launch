import { useState } from 'react';

import { CheckCircle2, Download, Printer } from 'lucide-react';

import type { BookData } from './types';

import { accountLedger, balanceSheet, cashFlow, profitAndLoss, trialBalance } from '../core/reports';

import { Alert, Badge, DateRangeFields, PageHeader } from './common';

import { dateLabel, exportCsv, fiscalStart, money, moneyInput, today } from './format';

import type { ReactNode } from 'react';

import { classificationReviewCount, reviewNotice } from './review';

type Report = 'trial' | 'profit' | 'balance' | 'cash' | 'equity';

const names: Record<Report, string> = {
  trial: 'Trial balance',
  profit: 'Profit & loss',
  balance: 'Balance sheet',
  cash: 'Cash flow',
  equity: 'Changes in equity',
};

type ReportRow = { code?: string; label: string; amount?: number; debit?: number; credit?: number; section?: boolean; total?: boolean };

export function ReportsView({ book, businessName }: { book: BookData; businessName: string }) {
  const [report, setReport] = useState<Report>('trial');
  const [from, setFrom] = useState(fiscalStart());
  const [to, setTo] = useState(today());
  const [hideZero, setHideZero] = useState(false);

  const tb = trialBalance(book, to);
  const pnl = profitAndLoss(book, { from, to });
  const bs = balanceSheet(book, to);
  const cf = cashFlow(book, { from, to });

  const rows: ReportRow[] = [];
  let status: ReactNode = (
    <>
      <CheckCircle2 size={14} />
      Calculated from posted journals
    </>
  );

  const section = (label: string) => rows.push({ label, section: true });
  const total = (label: string, amount: number) => rows.push({ label, amount, total: true });

  const accountRows = (values: { account: { code: string; name: string }; amount: number }[]) =>
    values
      .filter((value) => !hideZero || value.amount !== 0)
      .forEach((value) => rows.push({ code: value.account.code, label: value.account.name, amount: value.amount }));

  if (report === 'trial') {
    tb.rows
      .filter((row) => !hideZero || row.debit || row.credit)
      .forEach((row) => rows.push({ code: row.account.code, label: row.account.name, debit: row.debit, credit: row.credit }));
    rows.push({ label: 'Total', debit: tb.debit, credit: tb.credit, total: true });
    status = tb.balanced ? (
      <>
        <CheckCircle2 size={14} />
        Debits and credits agree
      </>
    ) : (
      <>Difference {money(tb.difference)} PKR</>
    );
  }

  if (report === 'profit') {
    section('Income');
    accountRows(pnl.income);
    total('Total income', pnl.totalIncome);
    section('Expenses');
    accountRows(pnl.expenses);
    total('Total expenses', pnl.totalExpenses);
    total('Net profit / (loss)', pnl.netProfit);
  }

  if (report === 'balance') {
    section('Assets');
    accountRows(bs.assets);
    total('Total assets', bs.totalAssets);
    section('Liabilities');
    accountRows(bs.liabilities);
    total('Total liabilities', bs.totalLiabilities);
    section('Owner’s equity');
    accountRows(bs.equity);
    rows.push({ label: 'Accumulated earnings / (loss)', amount: bs.retainedEarnings });
    total('Total equity', bs.totalEquity);
    total('Total liabilities and equity', bs.totalLiabilities + bs.totalEquity);
    status = bs.balanced ? (
      <>
        <CheckCircle2 size={14} />
        Assets equal liabilities and equity
      </>
    ) : (
      <>Difference {money(bs.difference)} PKR</>
    );
  }

  if (report === 'cash') {
    section('Cash flows from operating activities');
    rows.push({ label: 'Net operating cash flow', amount: cf.operating });
    section('Cash flows from investing activities');
    rows.push({ label: 'Net investing cash flow', amount: cf.investing });
    section('Cash flows from financing activities');
    rows.push({ label: 'Net financing cash flow', amount: cf.financing });
    if (cf.unclassified) rows.push({ label: 'Unclassified cash movements — review required', amount: cf.unclassified });
    total('Net change in cash and cash equivalents', cf.netChange);
    rows.push({ label: 'Opening cash and cash equivalents', amount: cf.opening });
    total('Closing cash and cash equivalents', cf.closing);
    status = cf.complete ? (
      <>
        <CheckCircle2 size={14} />
        Cash movement reconciles
      </>
    ) : (
      <>Classification review required</>
    );
  }

  if (report === 'equity') {
    const previousDate = new Date(`${from}T00:00:00Z`);
    previousDate.setUTCDate(previousDate.getUTCDate() - 1);
    const opening = balanceSheet(book, previousDate.toISOString().slice(0, 10));
    total('Opening owner’s equity including accumulated earnings', opening.totalEquity);
    section('Movements in equity accounts');
    book.accounts
      .filter((account) => account.type === 'equity' && account.posting)
      .forEach((account) => {
        const ledger = accountLedger(book, account.id, { from, to });
        const movement = ledger.closing - ledger.opening;
        if (!hideZero || movement) rows.push({ code: account.code, label: account.name, amount: movement });
      });
    rows.push({ label: 'Net profit / (loss) for the period', amount: pnl.netProfit });
    total('Closing owner’s equity', bs.totalEquity);
  }

  return (
    <>
      <PageHeader
        title="Reports"
        description="Financial statements drawn from one balanced general ledger."
        actions={
          <>
            <button className="ac-button" onClick={() => window.print()}>
              <Printer size={15} />
              Print
            </button>
            <button
              className="ac-button"
              onClick={() =>
                exportCsv(
                  names[report].toLowerCase().replaceAll(' ', '-'),
                  report === 'trial' ? ['Code', 'Account', 'Debit PKR', 'Credit PKR'] : ['Code', 'Account', 'Amount PKR'],
                  rows.map((row) =>
                    report === 'trial'
                      ? [
                          row.code || '',
                          row.label,
                          row.debit === undefined ? '' : moneyInput(row.debit),
                          row.credit === undefined ? '' : moneyInput(row.credit),
                        ]
                      : [row.code || '', row.label, row.amount === undefined ? '' : moneyInput(row.amount)],
                  ),
                )
              }
            >
              <Download size={15} />
              Export CSV
            </button>
          </>
        }
      />

      {classificationReviewCount(book, to) > 0 && <Alert>{reviewNotice}</Alert>}

      <div className="ac-report-controls">
        <div className="ac-tab-row ac-report-tabs">
          {(Object.keys(names) as Report[]).map((value) => (
            <button key={value} className={report === value ? 'active' : ''} onClick={() => setReport(value)}>
              {names[value]}
            </button>
          ))}
        </div>
        <div className="ac-toolbar">
          <DateRangeFields
            from={from}
            to={to}
            onFrom={(value) => {
              setFrom(value || fiscalStart());
              if (value > to) setTo(value);
            }}
            onTo={(value) => {
              setTo(value || today());
              if (value && value < from) setFrom(value);
            }}
          />
          <label className="ac-inline-check">
            <input type="checkbox" checked={hideZero} onChange={(event) => setHideZero(event.target.checked)} />
            Hide zero balances
          </label>
        </div>
      </div>

      {report === 'cash' && !cf.complete && (
        <Alert>Cash movements with mixed or unclassified noncash lines need review before this report can be treated as a complete cash flow statement.</Alert>
      )}

      <section className="ac-report-paper">
        <header>
          <div>
            <span className="ac-eyebrow">{businessName}</span>
            <h2>{names[report]}</h2>
            <p>{report === 'trial' || report === 'balance' ? `As at ${dateLabel(to)}` : `${dateLabel(from)} — ${dateLabel(to)}`}</p>
          </div>
          <Badge>PKR · Accrual basis</Badge>
        </header>
        <div className="ac-table-scroll">
          <table className="ac-report-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Account</th>
                {report === 'trial' ? (
                  <>
                    <th className="ac-number">Debit · PKR</th>
                    <th className="ac-number">Credit · PKR</th>
                  </>
                ) : (
                  <th className="ac-number">Amount · PKR</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.code || row.label}-${index}`} className={row.section ? 'ac-statement-section' : row.total ? 'ac-statement-total' : ''}>
                  <td>
                    <code>{row.code || ''}</code>
                  </td>
                  <td>{row.label}</td>
                  {report === 'trial' ? (
                    <>
                      <td className="ac-number">{row.debit === undefined ? '' : money(row.debit)}</td>
                      <td className="ac-number">{row.credit === undefined ? '' : money(row.credit)}</td>
                    </>
                  ) : (
                    <td className="ac-number">{row.amount === undefined ? '' : money(row.amount)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer>
          <span className="ac-report-proof">{status}</span>
          <span>Generated {dateLabel(today())}</span>
        </footer>
      </section>
      <p className="ac-report-disclosure">
        Prepared from the transactions recorded in this book. Accounting policies, supporting schedules and tax filings require separate review; these reports
        do not certify IFRS compliance.
      </p>
    </>
  );
}
