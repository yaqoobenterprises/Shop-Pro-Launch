import { expect, it } from 'vitest';
import { benchmarkReports } from '../scripts/benchmark_reports';

it('reconciles a large credit/cash/voided history through the actual XLSX bytes', () => {
  const result = benchmarkReports(10_000);
  expect(result.result).toBe('SYNTHETIC_REPORT_RECONCILED');
  expect(result.compressedBytes).toBeGreaterThan(0);
}, 30_000);
