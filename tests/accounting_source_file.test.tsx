import { createHash } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyBook } from '../src/accounting/core/chart';
import { MigrationView } from '../src/accounting/ui/MigrationView';
import { readUtf8Source } from '../src/accounting/ui/sourceFile';
import type { ImportPreview } from '../src/accounting/ui/types';

afterEach(cleanup);
function sourceFile(bytes: Uint8Array) {
  const file = new File([bytes], 'synthetic-source.csv', { type: 'text/csv' });
  const text = vi.fn();
  // JSDOM does not implement File.arrayBuffer; the browser's byte response is explicit here.
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  Object.defineProperty(file, 'text', { value: text });
  return { file, text };
}
const preview: ImportPreview = { fileName: 'synthetic-source.csv', sourceHash: 'synthetic', rowCount: 1, activeCount: 1, voidCount: 0, duplicateCount: 0, errors: [], warnings: [], rows: [], accountTotals: [] };

describe('original CSV source bytes', () => {
  it.each([true, false])('retains the exact browser-selected UTF-8 source and SHA-256, BOM=%s', async (bom) => {
    const original = `${bom ? '\ufeff' : ''}"Description","Amount"\r\n"دکان test","10.01"\r\n`;
    const bytes = new TextEncoder().encode(original);
    const { file, text } = sourceFile(bytes);
    const onPreview = vi.fn().mockResolvedValue(preview);
    render(<MigrationView book={emptyBook()} onPreviewImport={onPreview} onImport={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Select ledger CSV export'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Validate & preview' }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(1));
    const selected = onPreview.mock.calls[0][0] as string;
    expect(selected).toBe(original);
    expect(new TextEncoder().encode(selected)).toEqual(bytes);
    expect(createHash('sha256').update(selected, 'utf8').digest('hex')).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(text).not.toHaveBeenCalled();
  });
  it('rejects invalid UTF-8 before creating a preview or offering final import', async () => {
    const { file, text } = sourceFile(new Uint8Array([0x49, 0x44, 0x0a, 0xc3, 0x28]));
    const onPreview = vi.fn();
    render(<MigrationView book={emptyBook()} onPreviewImport={onPreview} onImport={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Select ledger CSV export'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Validate & preview' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('valid UTF-8 encoding');
    expect(onPreview).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm import' })).not.toBeInTheDocument();
    expect(text).not.toHaveBeenCalled();
  });
  it('keeps a leading BOM rather than silently accepting a different source fingerprint', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x49, 0x44, 0x0d, 0x0a]);
    expect((await readUtf8Source(sourceFile(bytes).file)).charCodeAt(0)).toBe(0xfeff);
  });
});
