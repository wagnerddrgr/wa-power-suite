import type { DeletedMessageRecord } from './types';

/**
 * Detects if a string is a raw base64-encoded image/thumbnail or image data URL.
 */
export function detectBase64ImageMime(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim();
  if (s.length < 40) return null;

  const dataUrlMatch = s.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i);
  if (dataUrlMatch) return dataUrlMatch[1].toLowerCase();

  // Check if string looks strictly like base64 (no spaces/punctuation other than + / = and optional newlines)
  const compact = s.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) return null;

  if (compact.startsWith('/9j/')) return 'image/jpeg';
  if (compact.startsWith('iVBORw0KGgo')) return 'image/png';
  if (compact.startsWith('R0lGOD')) return 'image/gif';
  if (compact.startsWith('UklGR')) return 'image/webp';
  return null;
}

export function toImageDataUrl(raw: string): string | null {
  const mime = detectBase64ImageMime(raw);
  if (!mime) return null;
  const trimmed = raw.trim();
  if (/^data:image\//i.test(trimmed)) return trimmed;
  return `data:${mime};base64,${trimmed.replace(/\s+/g, '')}`;
}

export function sanitizeDeletedRecordDisplay(record: DeletedMessageRecord): {
  text: string;
  previewDataUrl: string | null;
} {
  let previewDataUrl: string | null = record.thumbnailDataUrl || null;
  let body = (record.body || '').trim();
  const caption = (record.caption || '').trim();

  const bodyImgUrl = toImageDataUrl(body);
  if (bodyImgUrl) {
    if (!previewDataUrl) previewDataUrl = bodyImgUrl;
    body = '';
  }

  const captionImgUrl = toImageDataUrl(caption);
  const cleanCaption = captionImgUrl ? '' : caption;
  if (captionImgUrl && !previewDataUrl) {
    previewDataUrl = captionImgUrl;
  }

  // Also avoid dumping huge opaque base64 blobs on non-text messages
  if (
    !bodyImgUrl &&
    record.type !== 'text' &&
    body.length > 120 &&
    !/\s/.test(body) &&
    /^[A-Za-z0-9+/=]+$/.test(body)
  ) {
    body = '';
  }

  return {
    text: body || cleanCaption,
    previewDataUrl
  };
}

/**
 * Extracts the short message id after the last '_' so @lid and @c.us serialized IDs match.
 */
export function extractMsgShortId(rawId: string): string {
  if (!rawId) return '';
  const parts = String(rawId).split('_');
  return parts[parts.length - 1] || rawId;
}

export function formatCallDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function isImageHead(head: Uint8Array): string | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    head.length >= 4 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47
  ) {
    return 'image/png';
  }
  if (head.length >= 3 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) {
    return 'image/gif';
  }
  if (
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Validates that a candidate Blob's declared MIME and magic bytes truly match the expected
 * WhatsApp message type. Prevents video previews (JPEG) or tiny image thumbnails from being
 * mistakenly saved as the full video/image payload.
 */
export function validateMediaHeadBytes(
  head: Uint8Array,
  size: number,
  mediaType: string,
  declaredMime?: string
): { valid: boolean; detectedMime?: string } {
  const type = String(mediaType || '').toLowerCase();
  const mime = String(declaredMime || '').split(';')[0].trim().toLowerCase();
  const imgMagic = isImageHead(head);

  const isMp4 =
    head.length >= 8 &&
    head[4] === 0x66 &&
    head[5] === 0x74 &&
    head[6] === 0x79 &&
    head[7] === 0x70;
  const isWebm =
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3;
  const isOgg =
    head.length >= 4 &&
    head[0] === 0x4f &&
    head[1] === 0x67 &&
    head[2] === 0x67 &&
    head[3] === 0x53;
  const isMp3 =
    head.length >= 3 &&
    ((head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) ||
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0));
  const isWav =
    head.length >= 4 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    !imgMagic;

  if (type === 'video' || type === 'ptv' || type === 'gif') {
    if (mime.startsWith('image/') || imgMagic) {
      return { valid: false, detectedMime: imgMagic || mime };
    }
    if (isMp4) return { valid: size > 4096, detectedMime: 'video/mp4' };
    if (isWebm) return { valid: size > 4096, detectedMime: 'video/webm' };
    if (mime.startsWith('video/') && size > 4096) {
      return { valid: true, detectedMime: mime };
    }
    return { valid: false };
  }

  if (type === 'audio' || type === 'ptt') {
    if (mime.startsWith('image/') || imgMagic) {
      return { valid: false, detectedMime: imgMagic || mime };
    }
    if (isOgg) return { valid: size > 256, detectedMime: 'audio/ogg' };
    if (isMp3) return { valid: size > 256, detectedMime: 'audio/mpeg' };
    if (isWav) return { valid: size > 256, detectedMime: 'audio/wav' };
    if (isWebm) return { valid: size > 256, detectedMime: 'audio/webm' };
    if (isMp4) return { valid: size > 256, detectedMime: 'audio/mp4' };
    if (mime.startsWith('audio/') && size > 256) {
      return { valid: true, detectedMime: mime };
    }
    return { valid: false };
  }

  if (type === 'image') {
    if (size < 4096) return { valid: false, detectedMime: imgMagic || mime || undefined };
    if (imgMagic) return { valid: true, detectedMime: imgMagic };
    if (mime.startsWith('image/')) return { valid: true, detectedMime: mime };
    return { valid: false };
  }

  return { valid: size > 0, detectedMime: mime || undefined };
}
