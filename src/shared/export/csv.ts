import type { ExportDataset } from '../types';

function escapeCsvCell(value: unknown, separator: string): string {
  const str = value === null || value === undefined ? '' : String(value);
  const needsQuotes =
    str.includes(separator) || str.includes('"') || str.includes('\n') || str.includes('\r');
  const escaped = str.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

/**
 * Generates RFC 4180 CSV with UTF-8 BOM for proper accent handling in Excel.
 */
export function serializeCsv(dataset: ExportDataset, separator = ','): string {
  const lines: string[] = [];
  lines.push(dataset.headers.map((h) => escapeCsvCell(h, separator)).join(separator));
  for (const row of dataset.rows) {
    lines.push(
      dataset.headers.map((h) => escapeCsvCell(row[h], separator)).join(separator)
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
