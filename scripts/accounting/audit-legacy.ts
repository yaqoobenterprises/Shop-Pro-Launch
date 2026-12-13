import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { applyLegacyImport, previewLegacyImport } from '../../src/accounting/import/index';
import { emptyBook } from '../../src/accounting/core/chart';
import { assertBook } from '../../src/accounting/core/integrity';
import type { LegacyImportOptions, LegacySupplement } from '../../src/accounting/import/types';

const args = process.argv.slice(2);
const argument = (flag: string): string | undefined => {
  const index = args.indexOf(flag); return index < 0 ? undefined : args[index + 1];
};
const inputPath = argument('--csv');
if (!inputPath) throw new Error('Usage: npx tsx scripts/accounting/audit-legacy.ts --csv <export.csv> [--supplement <private-source.json>] [--mappings <reviewed-mappings.json>] [--output <private-backup-directory>]');
const privateRoot = resolve('backups/accounting');
const destination = resolve(argument('--output') || 'backups/accounting/legacy-audit');
const destinationRelative = relative(privateRoot, destination);
if (destinationRelative.startsWith('..') || destinationRelative.includes(':')) throw new Error('Audit output must remain inside the gitignored backups/accounting directory.');
const csv = await readFile(resolve(inputPath), 'utf8');
const supplementPath = argument('--supplement'), mappingsPath = argument('--mappings');
const supplement = supplementPath ? JSON.parse(await readFile(resolve(supplementPath), 'utf8')) as LegacySupplement : undefined;
const mappings = mappingsPath ? JSON.parse(await readFile(resolve(mappingsPath), 'utf8')) as Pick<LegacyImportOptions, 'categoryMappings' | 'rowMappings'> : {};
const preview = await previewLegacyImport(csv, { fileName: inputPath.split(/[\\/]/).at(-1), supplement, ...mappings });
await mkdir(destination, { recursive: true });
await copyFile(resolve(inputPath), resolve(destination, 'original-source.csv'));
await writeFile(resolve(destination, 'migration-preview.private.json'), JSON.stringify(preview, null, 2));
await writeFile(resolve(destination, 'migration-audit.private.json'), JSON.stringify({ id: preview.id, fileHash: preview.fileHash, blocked: preview.blocked, summary: preview.summary, issues: preview.issues }, null, 2));
if (!preview.blocked) {
  const stagedBook = applyLegacyImport(emptyBook(), preview);
  assertBook(stagedBook);
  await writeFile(resolve(destination, 'staged-book.private.json'), JSON.stringify(stagedBook, null, 2));
}
process.stdout.write(JSON.stringify({ outputDirectory: destination, fileHash: preview.fileHash, blocked: preview.blocked, summary: preview.summary, issuesByCode: Object.fromEntries([...new Set(preview.issues.map(issue => issue.code))].map(code => [code, preview.issues.filter(issue => issue.code === code).length])) }, null, 2));
