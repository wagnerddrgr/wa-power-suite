import type { DeletedMessageRecord, DeletedMessageSourceKind } from './types';

function isRawJid(val: string | undefined | null): boolean {
  if (!val) return true;
  const s = String(val).trim();
  if (!s) return true;
  return (
    s.includes('status@broadcast') ||
    /@(c\.us|s\.whatsapp\.net|lid|g\.us|newsletter|broadcast)$/i.test(s)
  );
}

function formatPhoneFromId(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim();
  if (s.includes('status@broadcast') || s.endsWith('@g.us') || s.endsWith('@newsletter') || s.endsWith('@lid')) {
    return undefined;
  }
  const beforeAt = s.split('@')[0].split(':')[0];
  const digits = beforeAt.replace(/\D/g, '');
  if (digits.length >= 7 && digits.length <= 15) {
    return `+${digits}`;
  }
  return undefined;
}

export function inferDeletedSourceKind(chatId: string): DeletedMessageSourceKind {
  const s = String(chatId || '').toLowerCase();
  if (s.includes('status@broadcast')) return 'status';
  if (s.endsWith('@g.us')) return 'group';
  if (s.endsWith('@newsletter')) return 'channel';
  return 'chat';
}

export function formatDeletedOrigin(
  item: Pick<DeletedMessageRecord, 'chatId' | 'chatName' | 'senderId' | 'senderName' | 'senderPhone' | 'sourceKind'>
): {
  sourceKind: DeletedMessageSourceKind;
  sourceBadge: string;
  primaryTitle: string;
  originLine: string;
} {
  const sourceKind = item.sourceKind ?? inferDeletedSourceKind(item.chatId);
  const friendlyChatName = !isRawJid(item.chatName) ? item.chatName.trim() : '';
  const friendlySender = !isRawJid(item.senderName) ? item.senderName.trim() : '';
  const formattedPhone =
    (item.senderPhone && item.senderPhone.trim()) ||
    formatPhoneFromId(item.senderId) ||
    formatPhoneFromId(item.chatId) ||
    '';

  if (sourceKind === 'status') {
    const primaryTitle = friendlySender || formattedPhone || 'Contato desconhecido';
    const hasDistinctPhone = Boolean(
      formattedPhone && !primaryTitle.replace(/\D/g, '').includes(formattedPhone.replace(/\D/g, ''))
    );
    return {
      sourceKind,
      sourceBadge: 'Status (Stories)',
      primaryTitle,
      originLine: hasDistinctPhone
        ? `Origem: Status (Stories) • ${formattedPhone}`
        : 'Origem: Status (Stories)'
    };
  }

  if (sourceKind === 'group') {
    const primaryTitle = friendlyChatName || 'Grupo';
    const originLine =
      friendlySender && friendlySender !== primaryTitle
        ? `Origem: Grupo • Enviado por ${friendlySender}`
        : 'Origem: Grupo';
    return {
      sourceKind,
      sourceBadge: 'Grupo',
      primaryTitle,
      originLine
    };
  }

  if (sourceKind === 'channel') {
    return {
      sourceKind,
      sourceBadge: 'Canal',
      primaryTitle: friendlyChatName || 'Canal',
      originLine: 'Origem: Canal'
    };
  }

  const primaryTitle = friendlyChatName || friendlySender || formattedPhone || 'Contato';
  const hasDistinctPhone = Boolean(
    formattedPhone && !primaryTitle.replace(/\D/g, '').includes(formattedPhone.replace(/\D/g, ''))
  );
  return {
    sourceKind,
    sourceBadge: 'Conversa',
    primaryTitle,
    originLine: hasDistinctPhone
      ? `Origem: Conversa privada • ${formattedPhone}`
      : 'Origem: Conversa privada'
  };
}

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
