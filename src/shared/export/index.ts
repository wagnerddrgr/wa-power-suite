import type { ExportDataset, ExportFormat, ExportRequest, WaExportSnapshot } from '../types';
import { serializeCsv } from './csv';
import { buildExportDataset, getAvailableCountries } from './filters';
import { serializeXlsx } from './xlsx';

export { buildExportDataset, getAvailableCountries, serializeCsv, serializeXlsx };

export interface ExportArtifact {
  dataset: ExportDataset;
  filename: string;
  mimeType: string;
  data: string | Uint8Array;
}

export function generateExportArtifact(
  snapshot: WaExportSnapshot,
  request: ExportRequest
): ExportArtifact {
  const dataset = buildExportDataset(snapshot, request);
  const stamp = new Date().toISOString().slice(0, 10);
  const format: ExportFormat = request.format;

  if (format === 'csv') {
    return {
      dataset,
      filename: `${dataset.filenameBase}-${stamp}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      data: serializeCsv(dataset)
    };
  }

  if (format === 'xlsx') {
    return {
      dataset,
      filename: `${dataset.filenameBase}-${stamp}.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      data: serializeXlsx(dataset)
    };
  }

  return {
    dataset,
    filename: `${dataset.filenameBase}-${stamp}.json`,
    mimeType: 'application/json;charset=utf-8',
    data: JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        mode: request.mode,
        total: dataset.rows.length,
        rows: dataset.rows
      },
      null,
      2
    )
  };
}

export function downloadExportArtifact(artifact: ExportArtifact): void {
  const blobPart: BlobPart =
    typeof artifact.data === 'string'
      ? artifact.data
      : (artifact.data.buffer.slice(
          artifact.data.byteOffset,
          artifact.data.byteOffset + artifact.data.byteLength
        ) as ArrayBuffer);
  const blob = new Blob([blobPart], { type: artifact.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = artifact.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
