import { useState } from 'react';
import { Check } from 'lucide-react';
import type { Account, ImportPreview } from './types';
import { Badge, Empty } from './common';
import { dateLabel, money } from './format';

export function ImportRecordsTable({
  preview,
  accounts,
  disabled,
  onResolve,
}: {
  preview: ImportPreview;
  accounts: Account[];
  disabled: boolean;
  onResolve?: (rowId: string, accountId: string) => Promise<void>;
}) {
  const [needsReview, setNeedsReview] = useState(() => preview.rows.some((row) => row.issue));
  const [page, setPage] = useState(0);
  const visibleRows = preview.rows.filter((row) => !needsReview || row.issue);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visibleRows.length / 25) - 1));
  return (
    <section className="ac-panel ac-section-gap">
      <div className="ac-panel-heading">
        <div>
          <h2>Source records & classification</h2>
          <p>Review the original evidence. Personal spending belongs in owner’s drawings.</p>
        </div>
        <label className="ac-inline-check">
          <input
            type="checkbox"
            checked={needsReview}
            onChange={(event) => {
              setNeedsReview(event.target.checked);
              setPage(0);
            }}
          />
          Needs review only
        </label>
      </div>
      {visibleRows.length ? (
        <div className="ac-table-scroll">
          <table className="ac-import-table">
            <thead>
              <tr>
                <th>Date / source</th>
                <th>Original category & description</th>
                <th>Source account</th>
                <th className="ac-number">Amount · PKR</th>
                <th>Classification</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.slice(currentPage * 25, currentPage * 25 + 25).map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className="ac-cell-primary ac-nowrap">{dateLabel(row.date)}</span>
                    <span className="ac-cell-secondary ac-capitalize">
                      {row.type} · {row.status}
                    </span>
                    <code className="ac-source-id" title={row.id}>
                      {row.id.slice(0, 8)}
                    </code>
                  </td>
                  <td>
                    <span className="ac-cell-primary">{row.category || row.type}</span>
                    <span className="ac-cell-secondary ac-source-description">{row.description || 'No additional description'}</span>
                    {row.issue && <small className="ac-warning">{row.issue}</small>}
                  </td>
                  <td>{row.account}</td>
                  <td className="ac-number">{money(row.amount)}</td>
                  <td>
                    {row.issue && onResolve ? (
                      <select
                        aria-label={`Classify source ${row.id}`}
                        disabled={disabled}
                        value={row.resolvedAccountId || ''}
                        onChange={(event) => {
                          if (event.target.value) void onResolve(row.id, event.target.value);
                        }}
                      >
                        <option value="">Choose account</option>
                        {accounts
                          .filter(
                            (account) =>
                              account.posting &&
                              account.active &&
                              !account.cash &&
                              !account.control &&
                              (row.type === 'expense'
                                ? account.type === 'expense' || account.type === 'equity'
                                : row.type === 'income'
                                  ? account.type === 'income'
                                  : true),
                          )
                          .map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.code} · {account.name}
                            </option>
                          ))}
                      </select>
                    ) : row.issue ? (
                      <Badge tone="amber">Review required</Badge>
                    ) : (
                      <Badge tone="green">
                        <Check size={11} />
                        Validated
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="No records need classification"
          detail="All source records pass the current classification rules. Clear the filter to inspect the complete file."
        />
      )}
      <div className="ac-pagination">
        <span>
          {visibleRows.length} records{needsReview ? ' requiring review' : ''}
        </span>
        <div>
          <button className="ac-button ac-button-small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            Previous
          </button>
          <button className="ac-button ac-button-small" disabled={(currentPage + 1) * 25 >= visibleRows.length} onClick={() => setPage(currentPage + 1)}>
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
