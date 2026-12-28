import { validateMediaHeadBytes } from '@shared/mediaUtils';
import { decryptWhatsAppMediaBytes } from '@shared/waCrypto';
import { discoverModules, jidToString } from './waStore';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface CapturedMedia {
  blob: Blob;
  mimeType: string;
  kind: 'audio' | 'video' | 'image';
  createdAt: number;
}

const blobUrlToMedia = new Map<string, CapturedMedia>();
const MAX_TRACKED_BLOBS = 80;
const MAX_TRACKED_BYTES = 35 * 1024 * 1024;
let lastCapturedAudio: CapturedMedia | null = null;
let lastPlayedAudio: CapturedMedia | null = null;
let hooksInstalled = false;

// Pre-captured full-resolution media cache indexed by serialized id and short id
const capturedMediaByMsgId = new Map<string, { blob: Blob; mimeType: string }>();
const mediaShortIdIndex = new Map<string, string>();
const MAX_MSG_MEDIA_CACHE = 80;

export function setCachedMediaForMsg(msgId: string, blob: Blob, mimeType: string): void {
  if (!msgId || !blob || blob.size === 0) return;
  if (capturedMediaByMsgId.size >= MAX_MSG_MEDIA_CACHE) {
    const oldest = capturedMediaByMsgId.keys().next().value;
    if (oldest) capturedMediaByMsgId.delete(oldest);
  }
  capturedMediaByMsgId.set(msgId, { blob, mimeType });
  const shortId = msgId.split('_').pop() || '';
  if (shortId) mediaShortIdIndex.set(shortId, msgId);
}

export function getCachedMediaForMsg(msgId: string): { blob: Blob; mimeType: string } | null {
  if (!msgId) return null;
  const direct = capturedMediaByMsgId.get(msgId);
  if (direct) return direct;
  const shortId = msgId.split('_').pop() || '';
  const mapped = shortId ? mediaShortIdIndex.get(shortId) : undefined;
  return mapped ? capturedMediaByMsgId.get(mapped) ?? null : null;
}

function classifyBlobMime(blob: Blob): { kind: 'audio' | 'video' | 'image'; mimeType: string } | null {
  const t = (blob.type || '').toLowerCase();
  if (t.startsWith('video/')) {
    return blob.size > 4096 ? { kind: 'video', mimeType: blob.type } : null;
  }
  if (t.startsWith('image/')) {
    return blob.size > 4096 ? { kind: 'image', mimeType: blob.type } : null;
  }
  if (
    t.startsWith('audio/') ||
    t.includes('ogg') ||
    t.includes('opus') ||
    t.includes('mpeg') ||
    t.includes('wav')
  ) {
    return blob.size > 512 ? { kind: 'audio', mimeType: blob.type || 'audio/ogg' } : null;
  }
  if (t.includes('mp4')) {
    return blob.size > 4096 ? { kind: 'video', mimeType: 'video/mp4' } : null;
  }
  if (t.includes('webm')) {
    return blob.size > 2048 ? { kind: 'video', mimeType: 'video/webm' } : null;
  }
  return null;
}

async function sniffMagic(blob: Blob): Promise<{ kind: 'audio' | 'video' | 'image'; mimeType: string } | null> {
  if (blob.size < 16) return null;
  try {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    // JPEG (skip tiny thumbnails < 4KB)
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
      return blob.size > 4096 ? { kind: 'image', mimeType: 'image/jpeg' } : null;
    }
    // PNG
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
      return blob.size > 4096 ? { kind: 'image', mimeType: 'image/png' } : null;
    }
    // WebP (RIFF....WEBP)
    if (
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
    ) {
      return blob.size > 4096 ? { kind: 'image', mimeType: 'image/webp' } : null;
    }
    // OggS
    if (head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) {
      return { kind: 'audio', mimeType: 'audio/ogg' };
    }
    // ID3 or MPEG frame sync
    if (
      (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) ||
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
    ) {
      return { kind: 'audio', mimeType: 'audio/mpeg' };
    }
    // RIFF WAVE
    if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46) {
      return { kind: 'audio', mimeType: 'audio/wav' };
    }
    // WebM EBML
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
      return blob.size > 65536
        ? { kind: 'video', mimeType: 'video/webm' }
        : { kind: 'audio', mimeType: 'audio/webm' };
    }
    // ftyp (MP4/M4A)
    if (head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
      return blob.size > 65536
        ? { kind: 'video', mimeType: 'video/mp4' }
        : { kind: 'audio', mimeType: 'audio/mp4' };
    }
  } catch {
    return null;
  }
  return null;
}

function trackBlobUrl(url: string, entry: CapturedMedia): void {
  if (blobUrlToMedia.size >= MAX_TRACKED_BLOBS) {
    const oldest = blobUrlToMedia.keys().next().value;
    if (oldest) blobUrlToMedia.delete(oldest);
  }
  blobUrlToMedia.set(url, entry);
  if (entry.kind === 'audio') {
    lastCapturedAudio = entry;
  }
}

export function installAudioBlobCapture(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;

  const origCreateObjectURL = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (obj: Blob | MediaSource): string {
    const url = origCreateObjectURL(obj);
    try {
      if (obj instanceof Blob && obj.size > 512 && obj.size <= MAX_TRACKED_BYTES) {
        const classified = classifyBlobMime(obj);
        if (classified) {
          trackBlobUrl(url, {
            blob: obj,
            mimeType: classified.mimeType,
            kind: classified.kind,
            createdAt: Date.now()
          });
        } else if (!obj.type) {
          sniffMagic(obj).then((detected) => {
            if (detected) {
              trackBlobUrl(url, {
                blob: obj,
                mimeType: detected.mimeType,
                kind: detected.kind,
                createdAt: Date.now()
              });
            }
          });
        }
      }
    } catch {
      // Never break URL.createObjectURL
    }
    return url;
  };

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    try {
      const src = this.currentSrc || this.src;
      if (src) {
        const tracked = blobUrlToMedia.get(src);
        if (tracked && tracked.kind === 'audio') {
          lastPlayedAudio = tracked;
        } else if (src.startsWith('blob:') && this.tagName === 'AUDIO') {
          fetch(src)
            .then((r) => r.blob())
            .then((blob) => {
              if (blob.size > 512) {
                const entry: CapturedMedia = {
                  blob,
                  mimeType: blob.type || 'audio/ogg',
                  kind: 'audio',
                  createdAt: Date.now()
                };
                trackBlobUrl(src, entry);
                lastPlayedAudio = entry;
              }
            })
            .catch(() => {});
        }
      }
    } catch {
      // Never break playback
    }
    return origPlay.call(this);
  };
}

export function getLastCapturedAudio(): { blob: Blob; mimeType: string } | null {
  const best = lastPlayedAudio ?? lastCapturedAudio;
  if (!best) return null;
  return { blob: best.blob, mimeType: best.mimeType };
}

export async function getTrackedBlobByUrl(
  url: string
): Promise<{ base64Data: string; mimeType: string } | null> {
  if (!url) return null;
  const entry = blobUrlToMedia.get(url);
  if (entry) {
    return {
      base64Data: await blobToBase64(entry.blob),
      mimeType: entry.mimeType
    };
  }
  if (url.startsWith('blob:')) {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      if (blob.size > 0) {
        return {
          base64Data: await blobToBase64(blob),
          mimeType: blob.type || 'application/octet-stream'
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function fetchEncryptedViaBackground(url: string): Promise<Uint8Array | null> {
  const id = `wap-bgf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMsg);
      resolve(null);
    }, 20_000);

    const onMsg = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== '__WAP_BG_FETCH_RES__' || data.id !== id) return;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      if (data.ok && typeof data.base64Data === 'string' && data.base64Data) {
        try {
          resolve(base64ToUint8Array(data.base64Data));
          return;
        } catch {
          resolve(null);
          return;
        }
      }
      resolve(null);
    };

    window.addEventListener('message', onMsg);
    window.postMessage({ source: '__WAP_BG_FETCH_REQ__', id, url }, '*');
  });
}

async function resolveOpaqueBlob(opaque: any): Promise<Blob | null> {
  if (!opaque) return null;
  if (opaque instanceof Blob) return opaque.size > 0 ? opaque : null;
  if (opaque._blob instanceof Blob && opaque._blob.size > 0) return opaque._blob;
  if (typeof opaque.forceToBlob === 'function') {
    try {
      const b = await opaque.forceToBlob();
      if (b instanceof Blob && b.size > 0) return b;
    } catch {
      // ignore
    }
  }
  if (typeof opaque.url === 'function') {
    try {
      const u = opaque.url();
      if (typeof u === 'string' && u.startsWith('blob:')) {
        const cached = blobUrlToMedia.get(u);
        if (cached) return cached.blob;
        const res = await fetch(u);
        const b = await res.blob();
        if (b.size > 0) return b;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function isBlobValidForMsgType(
  blob: Blob | null,
  msgType: string,
  defaultMime: string
): Promise<{ valid: boolean; mimeType: string }> {
  if (!blob || blob.size === 0) return { valid: false, mimeType: defaultMime };
  try {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const declared = (blob.type || defaultMime || '').split(';')[0].trim().toLowerCase();
    const res = validateMediaHeadBytes(head, blob.size, msgType, declared);
    return {
      valid: res.valid,
      mimeType: (res.detectedMime || declared || defaultMime).split(';')[0].trim()
    };
  } catch {
    return { valid: false, mimeType: defaultMime };
  }
}

async function readFromLruMediaIdb(
  keys: string[],
  msgType: string,
  defaultMime: string
): Promise<Blob | null> {
  const cleanKeys = keys.filter(Boolean);
  if (cleanKeys.length === 0) return null;

  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open('lru-media-storage-idb');
    } catch {
      resolve(null);
      return;
    }
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
    req.onsuccess = async () => {
      const db = req.result;
      try {
        const storeNames = Array.from(db.objectStoreNames);
        for (const storeName of storeNames) {
          for (const key of cleanKeys) {
            const val: any = await new Promise((res) => {
              try {
                const tx = db.transaction(storeName, 'readonly');
                const getReq = tx.objectStore(storeName).get(key);
                getReq.onsuccess = () => res(getReq.result);
                getReq.onerror = () => res(undefined);
              } catch {
                res(undefined);
              }
            });
            if (!val) continue;
            let candidate: Blob | null = null;
            if (val instanceof Blob && val.size > 0) {
              candidate = val;
            } else if (val.blob instanceof Blob && val.blob.size > 0) {
              candidate = val.blob;
            } else if (val.data instanceof ArrayBuffer && val.data.byteLength > 0) {
              candidate = new Blob([val.data], { type: val.type || defaultMime });
            }
            if (candidate) {
              const check = await isBlobValidForMsgType(candidate, msgType, defaultMime);
              if (check.valid) {
                db.close();
                resolve(candidate);
                return;
              }
            }
          }
        }
        db.close();
        resolve(null);
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}

async function tryReadFromMsgInMemory(
  msg: any,
  msgType: string,
  defaultMime: string
): Promise<{ blob: Blob; mimeType: string } | null> {
  const check = async (b: Blob | null) => {
    if (!b) return null;
    const res = await isBlobValidForMsgType(b, msgType, defaultMime);
    if (!res.valid) return null;
    const normalized =
      b.type && b.type.split(';')[0].trim().toLowerCase() === res.mimeType.toLowerCase()
        ? b
        : new Blob([b], { type: res.mimeType });
    return { blob: normalized, mimeType: res.mimeType };
  };

  // 1) mediaData.mediaBlob (MediaOpaqueData)
  const fromMediaBlob = await check(await resolveOpaqueBlob(msg.mediaData?.mediaBlob));
  if (fromMediaBlob) return fromMediaBlob;

  // 2) mediaObject.mediaBlob / contentInfo.mediaBlob / entries
  const fromObjBlob = await check(await resolveOpaqueBlob(msg.mediaObject?.mediaBlob));
  if (fromObjBlob) return fromObjBlob;

  const fromContentInfo = await check(await resolveOpaqueBlob(msg.mediaObject?.contentInfo?.mediaBlob));
  if (fromContentInfo) return fromContentInfo;

  const entries = msg.mediaObject?.entries;
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      const b = await check(await resolveOpaqueBlob(entry?.mediaBlob ?? entry));
      if (b) return b;
    }
  }

  // 3) mediaData.blobUrl / __x_blobUrl / renderableUrl (skip JPEG previews on video messages!)
  const candidateUrls = [
    msg.mediaData?.blobUrl,
    msg.mediaData?.__x_blobUrl,
    msg.mediaData?.renderableUrl
  ].filter((u): u is string => typeof u === 'string' && u.startsWith('blob:'));

  for (const blobUrl of candidateUrls) {
    const cached = blobUrlToMedia.get(blobUrl);
    if (cached) {
      const ok = await check(cached.blob);
      if (ok) return ok;
    }
    try {
      const res = await fetch(blobUrl);
      const ok = await check(await res.blob());
      if (ok) return ok;
    } catch {
      // ignore revoked URL
    }
  }

  return null;
}

function resolveMmsUrls(msg: any): string[] {
  const urls: string[] = [];
  const push = (u: unknown) => {
    if (typeof u === 'string' && u.startsWith('https://') && !urls.includes(u)) {
      urls.push(u);
    }
  };
  push(msg.clientUrl);
  push(msg.deprecatedMms3Url);
  push(msg.mediaObject?.clientUrl);
  push(msg.mediaObject?.deprecatedMms3Url);
  if (typeof msg.directPath === 'string' && msg.directPath.startsWith('/')) {
    push(`https://mmg.whatsapp.net${msg.directPath}`);
  }
  if (typeof msg.mediaObject?.directPath === 'string' && msg.mediaObject.directPath.startsWith('/')) {
    push(`https://mmg.whatsapp.net${msg.mediaObject.directPath}`);
  }
  return urls;
}

async function tryDecryptFromCdn(
  msg: any,
  msgType: string,
  defaultMime: string
): Promise<{ blob: Blob; mimeType: string } | null> {
  const urls = resolveMmsUrls(msg);
  const mediaKey = msg.mediaKey ?? msg.mediaObject?.mediaKey;
  if (urls.length === 0 || !mediaKey) return null;

  for (const url of urls) {
    let encBytes: Uint8Array | null = null;
    try {
      const res = await fetch(url);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf && buf.byteLength > 10) encBytes = new Uint8Array(buf);
      }
    } catch {
      // CORS/CSP fallback to Background Service Worker below
    }

    if (!encBytes) {
      encBytes = await fetchEncryptedViaBackground(url);
    }
    if (!encBytes || encBytes.byteLength <= 10) continue;

    try {
      const plainBytes = await decryptWhatsAppMediaBytes(encBytes, mediaKey, msgType);
      const ab = plainBytes.buffer.slice(
        plainBytes.byteOffset,
        plainBytes.byteOffset + plainBytes.byteLength
      ) as ArrayBuffer;
      const cleanMime = defaultMime.split(';')[0].trim() || 'application/octet-stream';
      const candidate = new Blob([ab], { type: cleanMime });
      const check = await isBlobValidForMsgType(candidate, msgType, cleanMime);
      if (check.valid) {
        const finalBlob =
          check.mimeType === cleanMime ? candidate : new Blob([ab], { type: check.mimeType });
        return { blob: finalBlob, mimeType: check.mimeType };
      }
    } catch {
      // Try next candidate URL
    }
  }

  return null;
}

export async function extractBlobFromMsg(
  msg: any,
  options?: { maxBytes?: number; forceDownload?: boolean }
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (!msg) return null;
  const msgId = jidToString(msg.id);
  const msgType = String(msg.type || 'document').toLowerCase();
  const maxBytes = options?.maxBytes ?? MAX_TRACKED_BYTES;
  const defaultMime = String(
    msg.mimetype ||
      (msgType === 'ptt' || msgType === 'audio'
        ? 'audio/ogg'
        : msgType === 'image'
          ? 'image/jpeg'
          : msgType === 'video' || msgType === 'ptv' || msgType === 'gif'
            ? 'video/mp4'
            : 'application/octet-stream')
  )
    .split(';')[0]
    .trim();

  const accept = async (
    entry: { blob: Blob; mimeType: string } | null
  ): Promise<{ blob: Blob; mimeType: string } | null> => {
    if (!entry || !entry.blob || entry.blob.size === 0 || entry.blob.size > maxBytes) return null;
    const check = await isBlobValidForMsgType(entry.blob, msgType, entry.mimeType || defaultMime);
    if (!check.valid) return null;
    const finalMime = check.mimeType;
    const normalizedBlob =
      entry.blob.type.split(';')[0].trim().toLowerCase() === finalMime.toLowerCase()
        ? entry.blob
        : new Blob([entry.blob], { type: finalMime });
    const result = { blob: normalizedBlob, mimeType: finalMime };
    if (msgId) setCachedMediaForMsg(msgId, result.blob, result.mimeType);
    return result;
  };

  // Priority 1: pre-captured cache (validated!) or in-memory sources (rejects JPEG preview on video!)
  if (msgId) {
    const cached = await accept(getCachedMediaForMsg(msgId));
    if (cached) return cached;
  }
  const mem1 = await accept(await tryReadFromMsgInMemory(msg, msgType, defaultMime));
  if (mem1) return mem1;

  // Priority 2: direct CDN fetch across all candidate URLs (with Background CORS bypass) + WebCrypto decrypt
  if (resolveMmsUrls(msg).length > 0 && (msg.mediaKey ?? msg.mediaObject?.mediaKey)) {
    const cdnBlob = await accept(await tryDecryptFromCdn(msg, msgType, defaultMime));
    if (cdnBlob) return cdnBlob;
  }

  // Priority 3: WAWebDownloadMedia module or msg.downloadMedia
  const mods = discoverModules();
  if (options?.forceDownload) {
    if (typeof mods.DownloadMedia?.downloadMedia === 'function') {
      try {
        await mods.DownloadMedia.downloadMedia({
          msg,
          downloadEvenIfExpensive: true,
          rmrReason: 1
        });
        const memMod = await accept(await tryReadFromMsgInMemory(msg, msgType, defaultMime));
        if (memMod) return memMod;
      } catch {
        // continue
      }
    }
    if (typeof msg.downloadMedia === 'function') {
      try {
        await msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1 });
        const mem2 = await accept(await tryReadFromMsgInMemory(msg, msgType, defaultMime));
        if (mem2) return mem2;
      } catch {
        // continue
      }
    }
  }

  // Priority 4: DownloadManager.downloadAndMaybeDecrypt
  if (
    mods.DownloadManager?.downloadAndMaybeDecrypt &&
    (msg.directPath || msg.deprecatedMms3Url || msg.clientUrl) &&
    (msg.mediaKey ?? msg.mediaObject?.mediaKey)
  ) {
    try {
      const out: any = await mods.DownloadManager.downloadAndMaybeDecrypt({
        directPath: msg.directPath,
        deprecatedMms3Url: msg.deprecatedMms3Url || msg.clientUrl,
        encFilehash: msg.encFilehash,
        filehash: msg.filehash,
        mediaKey: msg.mediaKey ?? msg.mediaObject?.mediaKey,
        mediaKeyTimestamp: msg.mediaKeyTimestamp,
        type: msg.type,
        signal: new AbortController().signal
      });
      const payload = out?.decryptedMedia ?? out;
      if (payload instanceof Blob) {
        const res = await accept({ blob: payload, mimeType: payload.type || defaultMime });
        if (res) return res;
      } else if (payload instanceof ArrayBuffer && payload.byteLength > 0) {
        const res = await accept({
          blob: new Blob([payload], { type: defaultMime }),
          mimeType: defaultMime
        });
        if (res) return res;
      } else if (ArrayBuffer.isView(payload) && payload.byteLength > 0) {
        const copy = payload.buffer.slice(
          payload.byteOffset,
          payload.byteOffset + payload.byteLength
        ) as ArrayBuffer;
        const res = await accept({
          blob: new Blob([copy], { type: defaultMime }),
          mimeType: defaultMime
        });
        if (res) return res;
      }
    } catch {
      // continue to IDB cache
    }
  }

  // Priority 5: WhatsApp Web LRU media IndexedDB cache (all stores, validated!)
  const idbBlob = await readFromLruMediaIdb(
    [String(msg.filehash || ''), String(msg.encFilehash || '')],
    msgType,
    defaultMime
  );
  if (idbBlob) {
    const res = await accept({ blob: idbBlob, mimeType: idbBlob.type || defaultMime });
    if (res) return res;
  }

  return null;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : s);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
