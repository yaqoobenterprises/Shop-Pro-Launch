import { useState } from 'react';
import type { AccountingWorkspaceProps } from './types';
import { Badge, Empty, SearchInput } from './common';

const actions: Record<string, string> = {
  CREATE: 'Book created',
  POST: 'Journal posted',
  IMPORT: 'Source records imported',
  REVERSE: 'Journal reversed',
  ACCOUNT: 'Account saved',
  DELETE_ACCOUNT: 'Unused account deleted',
  PARTY: 'Contact saved',
  ALLOCATE: 'Payment allocated',
  UNALLOCATE: 'Allocation reversed',
  RECONCILE: 'Statement reconciled',
  LOCK: 'Period locked',
  SETTINGS: 'Business details updated',
  RESTORE: 'Backup restored',
};
export function AuditView({ events = [] }: { events?: AccountingWorkspaceProps['auditEvents'] }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const query = search.trim().toLowerCase();
  const filtered = [...events]
    .filter((event) => `${actions[event.action] || event.action} ${event.operation || ''} ${event.revision || ''}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 50) - 1));
  return (
    <section className="ac-panel">
      <div className="ac-panel-heading">
        <div>
          <h2>Activity & audit</h2>
          <p>A chronological record of successful changes to this book.</p>
        </div>
        <Badge>{events.length} events</Badge>
      </div>
      <div className="ac-toolbar">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
          placeholder="Search action or operation reference"
        />
      </div>
      {filtered.length ? (
        <div className="ac-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Recorded · Pakistan time</th>
                <th>Action</th>
                <th>Book revision</th>
                <th>Operation reference</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(currentPage * 50, currentPage * 50 + 50).map((event) => (
                <tr key={event.id}>
                  <td className="ac-nowrap">{new Date(event.date).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}</td>
                  <td>{actions[event.action] || event.action}</td>
                  <td>{event.revision ?? '—'}</td>
                  <td>
                    <code>{event.operation || event.id}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={events.length ? 'No matching activity' : 'No recorded activity yet'}
          detail="Successful postings, corrections, reconciliations and book changes appear here."
        />
      )}
      <div className="ac-pagination">
        <span>{filtered.length} events</span>
        <div>
          <button className="ac-button ac-button-small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            Previous
          </button>
          <button className="ac-button ac-button-small" disabled={(currentPage + 1) * 50 >= filtered.length} onClick={() => setPage(currentPage + 1)}>
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
