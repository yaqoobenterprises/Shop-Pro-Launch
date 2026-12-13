import { useState } from 'react';
import { Upload } from 'lucide-react';
import { Alert, Field } from './common';

export function BackupRestore({ onRestore, onSuccess }: { onRestore: (text: string) => Promise<void>; onSuccess: () => void }) {
  const [file, setFile] = useState<File>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="ac-backup-restore">
      <h3>Restore an existing book</h3>
      <p>This book has no financial transactions. Restore validates the complete backup before replacing the empty book.</p>
      <Field label="Accounting backup · JSON">
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          aria-label="Choose accounting backup"
          onChange={(event) => {
            setFile(event.target.files?.[0]);
            setConfirmed(false);
            setError('');
          }}
        />
      </Field>
      {file && (
        <label className="ac-check">
          <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
          Restore {file.name} into this empty book.
        </label>
      )}
      {error && <Alert tone="red">{error}</Alert>}
      <button
        className="ac-button"
        disabled={!file || !confirmed || busy}
        onClick={async () => {
          if (!file) return;
          setBusy(true);
          setError('');
          try {
            if (file.size > 20_000_000) throw new Error('This backup is too large for interactive restore.');
            await onRestore(await file.text());
            onSuccess();
          } catch (error) {
            setError(error instanceof Error ? error.message : 'The backup could not be restored.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Upload size={14} />
        {busy ? 'Restoring…' : 'Validate & restore backup'}
      </button>
    </div>
  );
}
