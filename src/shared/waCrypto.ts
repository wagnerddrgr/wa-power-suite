export function getMediaHkdfInfo(mediaType: string): string {
  const t = String(mediaType || '').toLowerCase();
  if (t === 'image' || t === 'sticker') return 'WhatsApp Image Keys';
  if (t === 'video' || t === 'gif' || t === 'ptv') return 'WhatsApp Video Keys';
  if (t === 'audio' || t === 'ptt') return 'WhatsApp Audio Keys';
  return 'WhatsApp Document Keys';
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Decrypts encrypted WhatsApp CDN media bytes using HKDF-SHA256 + AES-256-CBC (WebCrypto).
 * Produces the exact original full-resolution image, audio, or video bytes without needing
 * obfuscated internal WhatsApp modules or sending read/played receipts.
 */
export async function decryptWhatsAppMediaBytes(
  encBytes: Uint8Array,
  mediaKeyInput: string | Uint8Array | ArrayBuffer,
  mediaType: string
): Promise<Uint8Array> {
  if (!encBytes || encBytes.byteLength <= 10) {
    throw new Error('Dados criptografados inválidos ou truncados.');
  }

  const mediaKeyBytes =
    typeof mediaKeyInput === 'string'
      ? base64ToBytes(mediaKeyInput)
      : mediaKeyInput instanceof Uint8Array
        ? mediaKeyInput
        : new Uint8Array(mediaKeyInput);

  if (mediaKeyBytes.byteLength !== 32) {
    throw new Error(`mediaKey inválida (${mediaKeyBytes.byteLength} bytes; esperado 32).`);
  }

  const infoBytes = new TextEncoder().encode(getMediaHkdfInfo(mediaType));
  const saltBytes = new Uint8Array(32); // 32 zero bytes per WhatsApp media spec

  const hkdfKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(mediaKeyBytes),
    'HKDF',
    false,
    ['deriveBits']
  );

  const expandedBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(saltBytes),
      info: toArrayBuffer(infoBytes)
    },
    hkdfKey,
    112 * 8
  );

  const expanded = new Uint8Array(expandedBits);
  const iv = expanded.slice(0, 16);
  const cipherKeyBytes = expanded.slice(16, 48);

  // Strip trailing 10-byte HMAC-SHA256 truncated MAC
  const ciphertext = encBytes.slice(0, encBytes.byteLength - 10);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(cipherKeyBytes),
    { name: 'AES-CBC' },
    false,
    ['decrypt']
  );

  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(ciphertext)
  );

  return new Uint8Array(plainBuffer);
}
