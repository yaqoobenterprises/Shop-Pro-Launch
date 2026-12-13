import { useEffect, useRef, useState } from 'react';

import { Check, FileCheck2, FileUp, Upload } from 'lucide-react';

import type { AccountingWorkspaceProps, ImportPreview } from './types';

import { Alert, Badge } from './common';

import { money } from './format';
import { ImportRecordsTable } from './ImportRecordsTable';
import { readUtf8Source } from './sourceFile';

type Props = Pick<AccountingWorkspaceProps, 'book' | 'onPreviewImport' | 'onResolveImport' | 'onImport' | 'onResumeImport'>;

export function MigrationView({ book, onPreviewImport, onResolveImport, onImport, onResumeImport }: Props) {
  const [file, setFile] = useState<File>();
  const [supplement, setSupplement] = useState<File>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  const unresolved = preview?.rows.filter((row) => row.issue && !row.resolvedAccountId) || [];

  const resume = useRef(onResumeImport);

  useEffect(() => {
    let active = true;
    if (!resume.current) return;
    setBusy(true);
    void resume
      .current()
      .then((saved) => {
        if (active && saved) {
          setPreview(saved);
        }
      })
      .catch((error) => {
        if (active) setError(error instanceof Error ? error.message : 'The staged import could not be reopened.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const previewImport = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setComplete(false);
    setAcknowledged(false);
    try {
      if (file.size > 10_000_000 || (supplement?.size || 0) > 20_000_000)
        throw new Error('The selected file is too large. Split exports into smaller batches.');
      const result = await onPreviewImport(await readUtf8Source(file), file.name, supplement ? await supplement.text() : undefined);
      setPreview(result);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The file could not be validated.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ac-migration">
      <section className="ac-panel">
        <div className="ac-panel-heading">
          <div>
            <h2>Import your existing records</h2>
            <p>Validate, classify and reconcile before anything posts to the ledger.</p>
          </div>
          <FileUp size={19} className="ac-muted" />
        </div>
        <div className="ac-import-source">
          <label className="ac-file-picker">
            <Upload size={20} />
            <span>
              <strong>{file?.name || 'Select ledger CSV export'}</strong>
              <small>Original source IDs, dates, descriptions and void history are preserved.</small>
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Select ledger CSV export"
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setPreview(undefined);
                setComplete(false);
                setError('');
              }}
            />
          </label>
          <label className="ac-field">
            <span>
              Supplementary source snapshot <small>Optional · JSON</small>
            </span>
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Supplementary source snapshot"
              disabled={busy}
              onChange={(event) => {
                setSupplement(event.target.files?.[0]);
                setPreview(undefined);
                setComplete(false);
              }}
            />
            <small>Use the source snapshot to restore transfers or account metadata omitted from a cashbook export.</small>
          </label>
          <div className="ac-import-source-footer">
            <p>Previewing a file does not post transactions.</p>
            <button className="ac-button ac-button-primary" disabled={!file || busy} onClick={previewImport}>
              <FileCheck2 size={15} />
              {busy ? 'Validating…' : 'Validate & preview'}
            </button>
          </div>
        </div>
      </section>

      {error && <Alert tone="red">{error}</Alert>}
      {complete && (
        <Alert tone="green">
          Import completed. Source records and the migration audit are preserved with your book. Review the Chart of Accounts and financial reports.
        </Alert>
      )}

      {preview && !complete ? (
        <>
          <div className="ac-import-summary">
            <div>
              <span>Source rows</span>
              <strong>{preview.rowCount}</strong>
            </div>
            <div>
              <span>Active records</span>
              <strong>{preview.activeCount}</strong>
            </div>
            <div>
              <span>Voided history</span>
              <strong>{preview.voidCount}</strong>
            </div>
            <div>
              <span>Already imported</span>
              <strong>{preview.duplicateCount}</strong>
            </div>
            <div>
              <span>Need classification</span>
              <strong className={unresolved.length ? 'ac-warning' : 'ac-positive'}>{unresolved.length}</strong>
            </div>
          </div>

          {preview.errors.length > 0 && (
            <Alert tone="red">
              <strong>Resolve these issues before importing</strong>
              <ul>
                {preview.errors.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            </Alert>
          )}
          {preview.warnings.length > 0 && (
            <Alert>
              <strong>Migration notes</strong>
              <ul>
                {preview.warnings.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            </Alert>
          )}

          <section className="ac-panel">
            <div className="ac-panel-heading">
              <div>
                <h2>Account reconciliation</h2>
                <p>Compare the original account closing balance to the staged ledger</p>
              </div>
              <Badge>PKR</Badge>
            </div>
            <div className="ac-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Source account</th>
                    <th className="ac-number">Source closing · PKR</th>
                    <th className="ac-number">Staged closing · PKR</th>
                    <th className="ac-number">Expected closing · PKR</th>
                    <th className="ac-number">Difference · PKR</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.accountTotals.map((total) => (
                    <tr key={total.name}>
                      <td>{total.name}</td>
                      <td className="ac-number">{total.sourceClosing === undefined ? '—' : money(total.sourceClosing)}</td>
                      <td className="ac-number">{money(total.amount)}</td>
                      <td className="ac-number">{total.expected === undefined ? 'Not supplied' : money(total.expected)}</td>
                      <td className={`ac-number ${total.difference ? 'ac-negative' : 'ac-positive'}`}>
                        {total.difference === undefined ? '—' : money(total.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <ImportRecordsTable
            key={preview.sourceHash}
            preview={preview}
            accounts={book.accounts}
            disabled={busy}
            onResolve={
              onResolveImport
                ? async (rowId, accountId) => {
                    setBusy(true);
                    setError('');
                    setAcknowledged(false);
                    try {
                      setPreview(await onResolveImport(preview, rowId, accountId));
                    } catch (error) {
                      setError(error instanceof Error ? error.message : 'Classification could not be updated.');
                    } finally {
                      setBusy(false);
                    }
                  }
                : undefined
            }
          />
          <section className="ac-import-confirm">
            <div>
              <h3>Ready to migrate</h3>
              <p>
                {preview.rowCount} source records · {preview.voidCount} void records retained as history · {preview.duplicateCount} duplicates detected
              </p>
              <label className="ac-check">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={busy || preview.errors.length > 0 || unresolved.length > 0}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                />
                I have reviewed the classifications and source account movements.
              </label>
            </div>
            <button
              className="ac-button ac-button-primary"
              disabled={busy || !acknowledged || preview.errors.length > 0 || unresolved.length > 0}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await onImport(preview, false);
                  setComplete(true);
                } catch (error) {
                  setError(error instanceof Error ? error.message : 'The import could not be completed.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Check size={15} />
              {busy ? 'Processing…' : 'Confirm import'}
            </button>
          </section>
          <p className="ac-source-hash">
            Source SHA-256 <code>{preview.sourceHash}</code>
          </p>
        </>
      ) : (
        !complete && (
          <div className="ac-import-principles">
            <div>
              <strong>1. Preserve</strong>
              <p>Keep every original source row, including voided records and transaction IDs.</p>
            </div>
            <div>
              <strong>2. Classify</strong>
              <p>Review ambiguous categories against your Chart of Accounts before posting.</p>
            </div>
            <div>
              <strong>3. Reconcile</strong>
              <p>Match source cash movements to balanced journal entries before finalizing.</p>
            </div>
          </div>
        )
      )}
    </div>
  );
}
