type CsvCell = string | number | { decimal: string };
const csvDecimalPattern = /^-?\d+(?:\.\d+)?$/;

export function csvDecimal(decimal: string): CsvCell {
  if (!csvDecimalPattern.test(decimal)) throw new Error('CSV amount must be a decimal.');
  return { decimal };
}

/**
 * Export tabular data directly to CSV download
 */
export function serializeCSV(headers: string[], rows: CsvCell[][]): string {
  const encodeCell = (value: CsvCell) => {
    if (value && typeof value === 'object') {
      if (!csvDecimalPattern.test(value.decimal)) throw new Error('CSV amount must be a decimal.');
      return '"' + value.decimal + '"';
    }
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\t\r\n ]*[=+\-@]/.test(text)) {
      text = `'${text}`;
    }
    return `"${text.replace(/"/g, '""')}"`;
  };

  return [
    headers.map(encodeCell).join(','),
    ...rows.map((row) => row.map(encodeCell).join(',')),
  ].join('\r\n');
}

export function exportToCSV(
  filename: string,
  headers: string[],
  rows: CsvCell[][],
  dateSuffix = new Date().toISOString().slice(0, 10)
) {
  const csvContent = `\uFEFF${serializeCSV(headers, rows)}`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}-${dateSuffix}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
