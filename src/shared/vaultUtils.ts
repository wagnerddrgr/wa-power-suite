import type { DeletedMessageRecord } from './types';

export function isDeletedRecordUnread(record: Pick<DeletedMessageRecord, 'viewedAt'>): boolean {
  return typeof record.viewedAt !== 'number' || record.viewedAt <= 0;
}

export function countUnreadRecords(
  records: ReadonlyArray<Pick<DeletedMessageRecord, 'viewedAt'>>
): number {
  let count = 0;
  for (const r of records) {
    if (isDeletedRecordUnread(r)) count += 1;
  }
  return count;
}

export function recordRequiresMediaReveal(
  item: Pick<DeletedMessageRecord, 'type'>,
  hasBlobUrl: boolean,
  previewDataUrl?: string
): boolean {
  if (item.type === 'audio' || item.type === 'ptt') {
    return hasBlobUrl;
  }
  if (item.type === 'video' || item.type === 'image') {
    return hasBlobUrl || Boolean(previewDataUrl);
  }
  return false;
}

export function applyViewedIds(
  records: DeletedMessageRecord[],
  ids: Iterable<string>,
  viewedAt = Date.now()
): DeletedMessageRecord[] {
  const idSet = new Set(ids);
  if (idSet.size === 0) return records;
  let changed = false;
  const next = records.map((record) => {
    if (idSet.has(record.id) && isDeletedRecordUnread(record)) {
      changed = true;
      return { ...record, viewedAt };
    }
    return record;
  });
  return changed ? next : records;
}
