import { describe, expect, it } from 'vitest';
import type { DeletedMessageRecord } from '@shared/types';
import {
  applyViewedIds,
  countUnreadRecords,
  isDeletedRecordUnread,
  recordRequiresMediaReveal
} from '@shared/vaultUtils';

function makeRecord(overrides: Partial<DeletedMessageRecord> = {}): DeletedMessageRecord {
  return {
    id: overrides.id ?? 'msg-1',
    chatId: '5511999999999@c.us',
    chatName: 'Contato Teste',
    senderId: '5511999999999@c.us',
    senderName: 'Contato Teste',
    type: 'text',
    body: 'Mensagem apagada',
    hasMediaBlob: false,
    originalTimestamp: 1700000000000,
    deletedAt: 1700000005000,
    ...overrides
  };
}

describe('vaultUtils', () => {
  it('treats records without positive viewedAt as unread', () => {
    expect(isDeletedRecordUnread(makeRecord())).toBe(true);
    expect(isDeletedRecordUnread(makeRecord({ viewedAt: undefined }))).toBe(true);
    expect(isDeletedRecordUnread(makeRecord({ viewedAt: 0 }))).toBe(true);
    expect(isDeletedRecordUnread(makeRecord({ viewedAt: -1 }))).toBe(true);
    expect(isDeletedRecordUnread(makeRecord({ viewedAt: 1700000010000 }))).toBe(false);
  });

  it('counts only unread records regardless of total stored items', () => {
    const items = [
      makeRecord({ id: '1', viewedAt: 1700000010000 }),
      makeRecord({ id: '2' }),
      makeRecord({ id: '3', viewedAt: 1700000020000 }),
      makeRecord({ id: '4' })
    ];
    expect(countUnreadRecords(items)).toBe(2);
    expect(countUnreadRecords([items[0], items[2]])).toBe(0);
    expect(countUnreadRecords([])).toBe(0);
  });

  it('requires explicit reveal only when media can be played or displayed', () => {
    expect(recordRequiresMediaReveal({ type: 'text' }, false)).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'text' }, true, 'data:image/jpeg;base64,abc')).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'other' }, true, 'data:image/jpeg;base64,abc')).toBe(false);

    expect(recordRequiresMediaReveal({ type: 'audio' }, false)).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'audio' }, false, 'data:image/jpeg;base64,abc')).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'audio' }, true)).toBe(true);

    expect(recordRequiresMediaReveal({ type: 'ptt' }, false)).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'ptt' }, true)).toBe(true);

    expect(recordRequiresMediaReveal({ type: 'image' }, false)).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'image' }, true)).toBe(true);
    expect(recordRequiresMediaReveal({ type: 'image' }, false, 'data:image/jpeg;base64,abc')).toBe(true);

    expect(recordRequiresMediaReveal({ type: 'video' }, false)).toBe(false);
    expect(recordRequiresMediaReveal({ type: 'video' }, true)).toBe(true);
    expect(recordRequiresMediaReveal({ type: 'video' }, false, 'data:image/jpeg;base64,abc')).toBe(true);
  });

  it('deducts newly viewed items, preserves existing viewedAt, and tracks new arrivals', () => {
    const initial = [
      makeRecord({ id: 'a', viewedAt: 1000 }),
      makeRecord({ id: 'b' }),
      makeRecord({ id: 'c' })
    ];
    expect(countUnreadRecords(initial)).toBe(2);

    const afterViewingB = applyViewedIds(initial, ['a', 'b'], 2500);
    expect(afterViewingB[0].viewedAt).toBe(1000);
    expect(afterViewingB[1].viewedAt).toBe(2500);
    expect(afterViewingB[2].viewedAt).toBeUndefined();
    expect(countUnreadRecords(afterViewingB)).toBe(1);

    // Calling again with already-viewed items returns the same reference
    expect(applyViewedIds(afterViewingB, ['a', 'b'], 3000)).toBe(afterViewingB);

    // New arriving item increments unread count while total stored grows
    const withNewArrival = [makeRecord({ id: 'd' }), ...afterViewingB];
    expect(withNewArrival.length).toBe(4);
    expect(countUnreadRecords(withNewArrival)).toBe(2);

    // Marking all remaining as viewed brings unread badge count to 0
    const allViewed = applyViewedIds(withNewArrival, ['c', 'd'], 4000);
    expect(countUnreadRecords(allViewed)).toBe(0);
    expect(allViewed[1].viewedAt).toBe(1000);
    expect(allViewed[2].viewedAt).toBe(2500);
    expect(allViewed[3].viewedAt).toBe(4000);
  });
});
