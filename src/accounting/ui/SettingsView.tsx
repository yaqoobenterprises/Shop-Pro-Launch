import { useState } from 'react';

import { Download, LockKeyhole, ShieldCheck } from 'lucide-react';

import type { AccountingWorkspaceProps } from './types';

import { Alert, AsyncForm, Badge, Field, PageHeader } from './common';

import { dateLabel } from './format';

import { MigrationView } from './MigrationView';

import { BackupRestore } from './BackupRestore';
import { AuditView } from './AuditView';
import { SourceDraftsPanel } from './SourceDraftsPanel';

export function SettingsView({ props, initialSection = 'book' }: { props: AccountingWorkspaceProps; initialSection?: 'book' | 'migration' }) {
  const [section, setSection] = useState<'book' | 'migration' | 'audit'>(initialSection);
  const [name, setName] = useState(props.businessName);
  const [date, setDate] = useState(props.lockDate || props.book.lockDate || '');
  const [notice, setNotice] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <>
      <PageHeader title="Settings" description="Your business, accounting period and source records." />
      <div className="ac-tab-row ac-settings-tabs">
        <button className={section === 'book' ? 'active' : ''} onClick={() => setSection('book')}>
          Book settings
        </button>
        <button className={section === 'migration' ? 'active' : ''} onClick={() => setSection('migration')}>
          Data migration
        </button>
        <button className={section === 'audit' ? 'active' : ''} onClick={() => setSection('audit')}>
          Activity &amp; audit
        </button>
      </div>

      {section === 'audit' ? (
        <AuditView events={props.auditEvents} />
      ) : section === 'migration' ? (
        <>
          <SourceDraftsPanel drafts={props.sourceDrafts} />
          <MigrationView
            book={props.book}
            onPreviewImport={props.onPreviewImport}
            onResolveImport={props.onResolveImport}
            onImport={props.onImport}
            onResumeImport={props.onResumeImport}
          />
        </>
      ) : (
        <div className="ac-settings-grid">
          {notice && <Alert tone="green">{notice}</Alert>}
          {error && <Alert tone="red">{error}</Alert>}

          <section className="ac-panel">
            <div className="ac-panel-heading">
              <div>
                <h2>Business details</h2>
                <p>One owner, one set of books</p>
              </div>
            </div>
            {props.onSaveBusinessName ? (
              <AsyncForm
                onClose={() => undefined}
                submitLabel="Save business details"
                submit={async () => {
                  await props.onSaveBusinessName?.(name.trim());
                  setNotice('Business details saved.');
                }}
              >
                <Field label="Business name">
                  <input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
                </Field>
                <div className="ac-setting-values">
                  <div>
                    <span>Entity type</span>
                    <strong>Sole proprietor</strong>
                  </div>
                  <div>
                    <span>Country / currency</span>
                    <strong>Pakistan / PKR</strong>
                  </div>
                  <div>
                    <span>Financial year</span>
                    <strong>1 July — 30 June</strong>
                  </div>
                  <div>
                    <span>Accounting basis</span>
                    <strong>Accrual · Double entry</strong>
                  </div>
                </div>
              </AsyncForm>
            ) : (
              <div className="ac-setting-values ac-panel-body">
                <div>
                  <span>Business</span>
                  <strong>{props.businessName}</strong>
                </div>
                <div>
                  <span>Country / currency</span>
                  <strong>Pakistan / PKR</strong>
                </div>
                <div>
                  <span>Financial year</span>
                  <strong>1 July — 30 June</strong>
                </div>
                <div>
                  <span>Accounting basis</span>
                  <strong>Accrual · Double entry</strong>
                </div>
              </div>
            )}
          </section>

          <section className="ac-panel">
            <div className="ac-panel-heading">
              <div>
                <h2>Period lock</h2>
                <p>Protect completed accounting periods</p>
              </div>
              <LockKeyhole size={18} className="ac-muted" />
            </div>
            <AsyncForm
              onClose={() => undefined}
              submitLabel="Save period lock"
              submit={async () => {
                await props.onSetLockDate(date);
                setNotice('Period lock saved.');
              }}
            >
              <Field label="Lock transactions through">
                <input type="date" value={date} required onChange={(event) => setDate(event.target.value)} />
              </Field>
              <p className="ac-form-note">
                Posting, reversals and allocations dated on or before the lock date are blocked. Review and reconcile the period before locking it.
              </p>
              <Badge>
                {props.lockDate || props.book.lockDate ? `Locked through ${dateLabel(props.lockDate || props.book.lockDate || '')}` : 'No period is locked'}
              </Badge>
            </AsyncForm>
          </section>

          <section className="ac-panel">
            <div className="ac-panel-heading">
              <div>
                <h2>Data & backup</h2>
                <p>Keep an independent copy of your financial records</p>
              </div>
              <ShieldCheck size={18} className="ac-muted" />
            </div>
            <div className="ac-panel-body">
              <p className="ac-body-copy">
                A complete backup includes the chart, journals, contacts, documents, allocations and preserved import sources. Store it somewhere private.
              </p>
              {props.onExportBackup && (
                <button
                  className="ac-button"
                  disabled={backupBusy}
                  onClick={async () => {
                    setBackupBusy(true);
                    setError('');
                    try {
                      await props.onExportBackup?.();
                      setNotice('Backup exported.');
                    } catch (error) {
                      setError(error instanceof Error ? error.message : 'Backup could not be exported.');
                    } finally {
                      setBackupBusy(false);
                    }
                  }}
                >
                  <Download size={15} />
                  {backupBusy ? 'Exporting…' : 'Export full backup'}
                </button>
              )}
              {props.onRestoreBackup &&
                !props.book.journals.length &&
                !props.book.parties.length &&
                !props.book.documents.length &&
                !props.book.allocations.length && (
                  <BackupRestore onRestore={props.onRestoreBackup} onSuccess={() => setNotice('Backup restored. The complete book has been validated.')} />
                )}
            </div>
          </section>

          <section className="ac-panel">
            <div className="ac-panel-heading">
              <div>
                <h2>Book integrity</h2>
                <p>Accounting safeguards in this workspace</p>
              </div>
            </div>
            <div className="ac-setting-values ac-panel-body">
              <div>
                <span>Posted entries</span>
                <strong>Immutable · Reversal corrections</strong>
              </div>
              <div>
                <span>Receivables & payables</span>
                <strong>Controlled subsidiary ledgers</strong>
              </div>
              <div>
                <span>Amounts</span>
                <strong>Integer minor units · Two decimals</strong>
              </div>
              <div>
                <span>Data location</span>
                <strong>{props.mode === 'cloud' ? 'Authenticated cloud book' : 'Local review on this device'}</strong>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
