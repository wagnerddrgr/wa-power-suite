import { describe, expect, it } from 'vitest';
import type { DeletedMessageRecord } from '@shared/types';
import {
  applyViewedIds,
  countUnreadRecords,
  formatDeletedOrigin,
  inferDeletedSourceKind,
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

  it('infers and formats deleted item origins for Status, Group, Channel, and Chat', () => {
    expect(inferDeletedSourceKind('status@broadcast')).toBe('status');
    expect(inferDeletedSourceKind('120363000000@g.us')).toBe('group');
    expect(inferDeletedSourceKind('120363111111@newsletter')).toBe('channel');
    expect(inferDeletedSourceKind('5511999999999@c.us')).toBe('chat');

    const statusNamed = formatDeletedOrigin({
      chatId: 'status@broadcast',
      chatName: 'status@broadcast',
      senderId: '5511988887777@c.us',
      senderName: 'Maria Silva',
      senderPhone: '+5511988887777'
    });
    expect(statusNamed.sourceKind).toBe('status');
    expect(statusNamed.sourceBadge).toBe('Status (Stories)');
    expect(statusNamed.primaryTitle).toBe('Maria Silva');
    expect(statusNamed.originLine).toBe('Origem: Status (Stories) • +5511988887777');

    const statusPhoneOnly = formatDeletedOrigin({
      chatId: 'status@broadcast',
      chatName: 'Status (Stories)',
      senderId: '5511988887777@c.us',
      senderName: '5511988887777@c.us'
    });
    expect(statusPhoneOnly.primaryTitle).toBe('+5511988887777');
    expect(statusPhoneOnly.originLine).toBe('Origem: Status (Stories)');

    const statusUnknown = formatDeletedOrigin({
      chatId: 'status@broadcast',
      chatName: 'status@broadcast',
      senderId: '135201476849687@lid',
      senderName: '135201476849687@lid'
    });
    expect(statusUnknown.primaryTitle).toBe('Contato desconhecido');
    expect(statusUnknown.originLine).toBe('Origem: Status (Stories)');

    const groupOrigin = formatDeletedOrigin({
      chatId: '120363000000@g.us',
      chatName: 'Família',
      senderId: '5511977776666@c.us',
      senderName: 'João'
    });
    expect(groupOrigin.sourceBadge).toBe('Grupo');
    expect(groupOrigin.primaryTitle).toBe('Família');
    expect(groupOrigin.originLine).toBe('Origem: Grupo • Enviado por João');

    const channelOrigin = formatDeletedOrigin({
      chatId: '120363111111@newsletter',
      chatName: 'Notícias Tech',
      senderId: '120363111111@newsletter',
      senderName: 'Notícias Tech'
    });
    expect(channelOrigin.sourceBadge).toBe('Canal');
    expect(channelOrigin.primaryTitle).toBe('Notícias Tech');
    expect(channelOrigin.originLine).toBe('Origem: Canal');

    const dmOrigin = formatDeletedOrigin({
      chatId: '5511999999999@c.us',
      chatName: 'Wagner',
      senderId: '5511999999999@c.us',
      senderName: 'Wagner'
    });
    expect(dmOrigin.sourceBadge).toBe('Conversa');
    expect(dmOrigin.primaryTitle).toBe('Wagner');
    expect(dmOrigin.originLine).toBe('Origem: Conversa privada • +5511999999999');

    const lidOrigin = formatDeletedOrigin({
      chatId: '135201476849687@lid',
      chatName: '135201476849687@lid',
      senderId: '135201476849687@lid',
      senderName: '135201476849687@lid'
    });
    expect(lidOrigin.primaryTitle).toBe('Contato');
    expect(lidOrigin.originLine).toBe('Origem: Conversa privada');
  });
});
