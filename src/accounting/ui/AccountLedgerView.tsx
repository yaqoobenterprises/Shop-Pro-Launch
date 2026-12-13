import { useState } from 'react';
import { Download, Pencil } from 'lucide-react';
import type { Account, BookData } from './types';
import { accountLedger } from '../core/reports';
import { DateRangeFields, Empty, PageHeader, Reference, SearchInput } from './common';
import { dateLabel, exportCsv, money, moneyInput, today } from './format';

export function AccountLedgerView({ book, account, onBack, onEdit }: { book: BookData; account: Account; onBack: () => void; onEdit: () => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today());
  const [search, setSearch] = useState('');

  const ledger = accountLedger(book, account.id, { from: from || undefined, to: to || undefined });
  const query = search.toLowerCase();
  const rows = ledger.rows.filter((row) => !query || `${row.reference} ${row.memo}`.toLowerCase().includes(query));

  return (
    <>
      <PageHeader
        back={onBack}
        eyebrow={`${account.code} · ${account.type}${account.control ? ' · Control account' : ''}`}
        title={account.name}
        description="Complete account history, in posting order, with a running balance."
        actions={
          <>
            <button className="ac-button" onClick={onEdit}>
              <Pencil size={14} />
              Edit account
            </button>
            <button
              className="ac-button"
              disabled={!rows.length}
              onClick={() =>
                exportCsv(
                  `ledger-${account.code}`,
                  ['Date', 'Reference', 'Description', 'Debit PKR', 'Credit PKR', 'Running balance PKR'],
                  rows.map((row) => [row.date, row.reference, row.memo, moneyInput(row.debit), moneyInput(row.credit), moneyInput(row.balance)]),
                )
              }
            >
              <Download size={15} />
              Export ledger
            </button>
          </>
        }
      />

      <div className="ac-ledger-summary">
        <div>
          <span>Opening balance</span>
          <strong>{money(ledger.opening)}</strong>
        </div>
        <div>
          <span>Debits</span>
          <strong>{money(ledger.debit)}</strong>
        </div>
        <div>
          <span>Credits</span>
          <strong>{money(ledger.credit)}</strong>
        </div>
        <div>
          <span>Closing balance · PKR</span>
          <strong>{money(ledger.closing)}</strong>
        </div>
      </div>

      <section className="ac-panel">
        <div className="ac-toolbar">
          <SearchInput value={search} onChange={setSearch} placeholder="Search ledger reference or description" />
          <DateRangeFields
            from={from}
            to={to}
            onFrom={(value) => {
              setFrom(value);
              if (to && value > to) setTo(value);
            }}
            onTo={(value) => {
              setTo(value);
              if (from && value < from) setFrom(value);
            }}
          />
        </div>
        {search && (
          <div className="ac-filter-note">Search filters displayed rows. Running balances and totals retain all transactions within the selected period.</div>
        )}

        <div className="ac-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Description</th>
                <th className="ac-number">Debit · PKR</th>
                <th className="ac-number">Credit · PKR</th>
                <th className="ac-number">Balance · PKR</th>
              </tr>
            </thead>
            <tbody>
              <tr className="ac-opening-row">
                <td>{from ? dateLabel(from) : 'Beginning'}</td>
                <td colSpan={4}>Opening balance</td>
                <td className="ac-number">{money(ledger.opening)}</td>
              </tr>
              {rows.map((row) => (
                <tr key={row.lineId}>
                  <td className="ac-nowrap">{dateLabel(row.date)}</td>
                  <td>
                    <span className="ac-cell-primary">
                      <Reference value={row.reference} />
                    </span>
                    {row.sourceId && <span className="ac-cell-secondary">Imported</span>}
                  </td>
                  <td>{row.memo}</td>
                  <td className="ac-number">{row.debit ? money(row.debit) : '—'}</td>
                  <td className="ac-number">{row.credit ? money(row.credit) : '—'}</td>
                  <td className="ac-number ac-balance-cell">{money(row.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={3}>Period totals and closing balance</th>
                <td className="ac-number">{money(ledger.debit)}</td>
                <td className="ac-number">{money(ledger.credit)}</td>
                <td className="ac-number">{money(ledger.closing)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {!rows.length && <Empty title="No ledger movements" detail="Transactions for this account will appear here after posting." />}
        <div className="ac-table-footer">
          <span>{rows.length} movements</span>
          <span>{account.type === 'asset' || account.type === 'expense' ? 'Debit' : 'Credit'} balance convention · PKR</span>
        </div>
      </section>
    </>
  );
}
