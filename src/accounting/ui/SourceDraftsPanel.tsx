import type { AccountingWorkspaceProps } from './types';
import { ArrowRight } from 'lucide-react';
import { Alert, Badge } from './common';
import { dateLabel, money } from './format';

export function SourceDraftNotice({ drafts = [], onReview }: { drafts?: AccountingWorkspaceProps['sourceDrafts']; onReview?: () => void }) {
  const count = drafts.filter((draft) => draft.status === 'unposted-review').length;
  return count ? (
    <Alert>
      <div>
        {count} unposted source {count === 1 ? 'draft' : 'drafts'} preserved for review.{' '}
        {onReview && (
          <button className="ac-text-button" onClick={onReview}>
            Review preserved drafts
            <ArrowRight size={14} />
          </button>
        )}
      </div>
    </Alert>
  ) : null;
}

/** Historical source evidence; these records never create a posting from the interface. */
export function SourceDraftsPanel({ drafts = [] }: { drafts?: AccountingWorkspaceProps['sourceDrafts'] }) {
  if (!drafts.length) return null;
  return (
    <section className="ac-panel ac-source-drafts">
      <div className="ac-panel-heading">
        <div>
          <h2>Preserved source drafts</h2>
          <p>Unposted drafts are retained for review and do not affect account balances or financial statements.</p>
        </div>
        <Badge>{drafts.length} preserved</Badge>
      </div>
      <div className="ac-table-scroll">
        <table>
          <thead>
            <tr>
              <th>Business date</th>
              <th>Original description</th>
              <th>Proposed type</th>
              <th className="ac-number">Proposed amount · PKR</th>
              <th>Source status</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => (
              <tr key={draft.id}>
                <td className="ac-nowrap">{dateLabel(draft.date)}</td>
                <td>
                  <bdi>{draft.description || 'No source description'}</bdi>
                  <span className="ac-cell-secondary">
                    Draft <code>{draft.id}</code>
                  </span>
                  {draft.linkedSourceId && (
                    <span className="ac-cell-secondary">
                      Linked source <code>{draft.linkedSourceId}</code>
                    </span>
                  )}
                </td>
                <td className="ac-capitalize">{draft.type}</td>
                <td className="ac-number">{money(draft.amount)}</td>
                <td>
                  <Badge tone={draft.status === 'unposted-review' ? 'amber' : 'neutral'}>
                    {draft.status === 'unposted-review'
                      ? 'Unposted · review required'
                      : draft.status === 'linked-voided'
                        ? 'Linked to voided source'
                        : 'Linked to active source'}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ac-panel-note">
        Verify the business purpose, account and classification before recording any unposted draft. Linked drafts preserve the original source status.
      </div>
    </section>
  );
}
