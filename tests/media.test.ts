import { describe, expect, it } from 'vitest';
import { mergeSettings } from '@shared/defaults';
import {
  detectBase64ImageMime,
  extractMsgShortId,
  formatCallDuration,
  sanitizeDeletedRecordDisplay,
  validateMediaHeadBytes
} from '@shared/mediaUtils';
import { decryptWhatsAppMediaBytes, getMediaHkdfInfo } from '@shared/waCrypto';
import type { DeletedMessageRecord } from '@shared/types';

describe('mediaUtils', () => {
  it('detects raw base64 image thumbnails and ignores regular text', () => {
    const fakeJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxISEhUTExMWFRUXGBgY';
    const fakePng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQ';
    expect(detectBase64ImageMime(fakeJpeg)).toBe('image/jpeg');
    expect(detectBase64ImageMime(fakePng)).toBe('image/png');
    expect(detectBase64ImageMime('Olá, tudo bem com você hoje? Isso é apenas texto comum!')).toBeNull();
  });

  it('converts raw base64 body into previewDataUrl and never leaks base64 text', () => {
    const fakeJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxISEhUTExMWFRUXGBgY';
    const record: DeletedMessageRecord = {
      id: 'false_135201476849687@lid_3EB0ABC123',
      chatId: '135201476849687@lid',
      chatName: 'Wagner Diniz',
      senderId: '135201476849687@lid',
      senderName: 'Wagner Diniz',
      type: 'video',
      body: fakeJpeg,
      caption: 'Olha esse vídeo',
      hasMediaBlob: false,
      originalTimestamp: Date.now(),
      deletedAt: Date.now()
    };
    const res = sanitizeDeletedRecordDisplay(record);
    expect(res.text).toBe('Olha esse vídeo');
    expect(res.previewDataUrl).toBe(`data:image/jpeg;base64,${fakeJpeg}`);

    const noCaption = sanitizeDeletedRecordDisplay({ ...record, caption: undefined });
    expect(noCaption.text).toBe('');
    expect(noCaption.previewDataUrl?.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('extracts short message ids for @lid vs @c.us matching', () => {
    expect(extractMsgShortId('false_135201476849687@lid_3EB0ABC123')).toBe('3EB0ABC123');
    expect(extractMsgShortId('false_5511999999999@c.us_3EB0ABC123')).toBe('3EB0ABC123');
  });

  it('formats call durations cleanly', () => {
    expect(formatCallDuration(0)).toBe('00:00');
    expect(formatCallDuration(65_000)).toBe('01:05');
    expect(formatCallDuration(3_723_000)).toBe('01:02:03');
  });

  it('merges default callRecording settings cleanly', () => {
    const merged = mergeSettings({ callRecording: { enabled: true, autoRecord: true, recordVideo: false, autoDownloadOnEnd: true } });
    expect(merged.callRecording.autoRecord).toBe(true);
    expect(merged.callRecording.recordVideo).toBe(false);

    const defaulted = mergeSettings({});
    expect(defaulted.callRecording.enabled).toBe(true);
    expect(defaulted.callRecording.autoDownloadOnEnd).toBe(true);
  });
});

async function encryptAsWhatsAppMedia(
  plainBytes: Uint8Array,
  mediaKey: Uint8Array,
  mediaType: string
): Promise<Uint8Array> {
  const hkdfKey = await crypto.subtle.importKey(
    'raw',
    mediaKey.buffer.slice(mediaKey.byteOffset, mediaKey.byteOffset + mediaKey.byteLength) as ArrayBuffer,
    'HKDF',
    false,
    ['deriveBits']
  );
  const expanded = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(32),
        info: new TextEncoder().encode(getMediaHkdfInfo(mediaType))
      },
      hkdfKey,
      112 * 8
    )
  );
  const iv = expanded.slice(0, 16);
  const cipherKey = await crypto.subtle.importKey(
    'raw',
    expanded.slice(16, 48),
    { name: 'AES-CBC' },
    false,
    ['encrypt']
  );
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-CBC', iv },
      cipherKey,
      plainBytes.buffer.slice(plainBytes.byteOffset, plainBytes.byteOffset + plainBytes.byteLength) as ArrayBuffer
    )
  );
  // Append 10-byte dummy MAC matching WhatsApp CDN format
  const out = new Uint8Array(encrypted.byteLength + 10);
  out.set(encrypted, 0);
  out.set(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), encrypted.byteLength);
  return out;
}

describe('waCrypto', () => {
  it('decrypts image, audio/ptt, and video payloads byte-for-byte', async () => {
    const key = new Uint8Array(32);
    crypto.getRandomValues(key);
    const keyBase64 = btoa(String.fromCharCode(...key));
    const sample = new TextEncoder().encode('WA-HD-MEDIA-PAYLOAD-0123456789-ABCDEFGHIJ');

    for (const type of ['image', 'audio', 'ptt', 'video']) {
      const enc = await encryptAsWhatsAppMedia(sample, key, type);
      const dec = await decryptWhatsAppMediaBytes(enc, keyBase64, type);
      expect(Array.from(dec)).toEqual(Array.from(sample));
    }
  });
});

describe('validateMediaHeadBytes', () => {
  const jpegHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const mp4Head = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const oggHead = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0]);

  it('rejects JPEG previews for video and audio messages', () => {
    expect(validateMediaHeadBytes(jpegHead, 12000, 'video', 'image/jpeg').valid).toBe(false);
    expect(validateMediaHeadBytes(jpegHead, 12000, 'video', 'video/mp4').valid).toBe(false);
    expect(validateMediaHeadBytes(jpegHead, 12000, 'audio', 'audio/ogg').valid).toBe(false);
  });

  it('accepts valid MP4 for video and OggS for ptt/audio', () => {
    const vid = validateMediaHeadBytes(mp4Head, 150000, 'video');
    expect(vid.valid).toBe(true);
    expect(vid.detectedMime).toBe('video/mp4');

    const aud = validateMediaHeadBytes(oggHead, 8000, 'ptt');
    expect(aud.valid).toBe(true);
    expect(aud.detectedMime).toBe('audio/ogg');
  });

  it('rejects tiny JPEG thumbnails for image and accepts full-size images', () => {
    expect(validateMediaHeadBytes(jpegHead, 1200, 'image', 'image/jpeg').valid).toBe(false);
    expect(validateMediaHeadBytes(jpegHead, 85000, 'image', 'image/jpeg').valid).toBe(true);
  });
});
