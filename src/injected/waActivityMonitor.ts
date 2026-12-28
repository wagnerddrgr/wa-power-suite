import { toImageDataUrl } from '@shared/mediaUtils';
import type { DeletedMessageType } from '@shared/types';
import { discoverModules, jidToString, safeModelsArray } from './waStore';
import { blobToBase64, extractBlobFromMsg } from './waMedia';
import { getStealthState } from './waStealth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type EmitFn = (event: string, payload: unknown) => void;

interface CachedMsg {
  id: string;
  chatId: string;
  chatName: string;
  senderId: string;
  senderName: string;
  type: DeletedMessageType;
  body: string;
  caption?: string;
  mimetype?: string;
  filename?: string;
  thumbnailDataUrl?: string;
  originalTimestamp: number;
  mediaBase64?: string;
}

const msgCache = new Map<string, CachedMsg>();
const msgObjById = new Map<string, any>();
const shortIdIndex = new Map<string, string>();
const pendingCaptures = new Map<string, Promise<void>>();
const MAX_CACHE = 1200;
const MAX_MEDIA_BYTES = 35 * 1024 * 1024;
let presenceSubscribed = false;
let msgSubscribed = false;
let chatActiveSubscribed = false;

function resolveKeyToId(key: any): string {
  if (!key) return '';
  if (typeof key === 'string') return key;
  if (typeof key._serialized === 'string') return key._serialized;
  if (key.id && key.remote) {
    const remote = jidToString(key.remote);
    const prefix = key.fromMe ? 'true' : 'false';
    return `${prefix}_${remote}_${key.id}`;
  }
  if (typeof key.id === 'string') return key.id;
  return jidToString(key);
}

function mapMsgType(raw: string): DeletedMessageType {
  const t = String(raw || '').toLowerCase();
  if (t === 'chat' || t === 'extended_text') return 'text';
  if (t === 'ptt') return 'ptt';
  if (t === 'audio') return 'audio';
  if (t === 'image') return 'image';
  if (t === 'video') return 'video';
  return 'other';
}

async function tryCaptureMedia(msg: any): Promise<{ base64: string; mimetype: string } | null> {
  const type = mapMsgType(msg.type);
  if (type !== 'audio' && type !== 'ptt' && type !== 'image' && type !== 'video') return null;

  try {
    const extracted = await extractBlobFromMsg(msg, {
      maxBytes: MAX_MEDIA_BYTES,
      forceDownload: true
    });
    if (!extracted) return null;
    return {
      base64: await blobToBase64(extracted.blob),
      mimetype: extracted.mimeType
    };
  } catch {
    // Non-fatal: keep text/thumbnail/metadata
  }
  return null;
}

function resolveFriendlyName(msg: any, chatId: string): string {
  const mods = discoverModules();
  const remoteWid = msg.id?.remote ?? msg.from;
  const chat = msg.chat ?? (remoteWid ? mods.ChatCollection?.get?.(remoteWid) : undefined);
  const contact = remoteWid ? mods.ContactCollection?.get?.(remoteWid) : undefined;
  const candidate =
    chat?.formattedTitle ||
    chat?.name ||
    contact?.name ||
    contact?.formattedName ||
    contact?.pushname ||
    msg.notifyName ||
    msg.senderObj?.name ||
    msg.senderObj?.pushname;
  return candidate ? String(candidate) : chatId;
}

function cacheIncomingMsg(msg: any): void {
  if (!msg || msg.id?.fromMe) return;
  const id = jidToString(msg.id);
  if (!id) return;
  const type = mapMsgType(msg.type);
  if (msg.type === 'revoked' || msg.type === 'protocol' || msg.type === 'gp2') return;

  const chatId = jidToString(msg.id?.remote ?? msg.from);
  const senderId = jidToString(msg.author ?? msg.from ?? chatId);
  const rawBody = typeof msg.body === 'string' ? msg.body : '';
  const rawCaption = typeof msg.caption === 'string' ? msg.caption : '';

  let thumbnailDataUrl: string | undefined;
  let cleanBody = '';
  let cleanCaption: string | undefined = rawCaption || undefined;

  if (type === 'image' || type === 'video') {
    const thumb = toImageDataUrl(rawBody);
    if (thumb) thumbnailDataUrl = thumb;
    cleanBody = rawCaption || (thumb ? '' : rawBody);
    if (thumb && rawCaption === rawBody) cleanCaption = undefined;
  } else if (type === 'audio' || type === 'ptt') {
    const thumb = toImageDataUrl(rawBody);
    if (thumb) thumbnailDataUrl = thumb;
    cleanBody = rawCaption || '';
  } else {
    const thumb = toImageDataUrl(rawBody);
    if (thumb) {
      thumbnailDataUrl = thumb;
      cleanBody = rawCaption || '';
    } else {
      cleanBody = rawBody || rawCaption;
    }
  }

  const chatName = resolveFriendlyName(msg, chatId);
  const senderName =
    msg.senderObj?.name ||
    msg.senderObj?.pushname ||
    msg.notifyName ||
    chatName ||
    senderId;

  const entry: CachedMsg = {
    id,
    chatId,
    chatName,
    senderId,
    senderName: String(senderName),
    type,
    body: cleanBody,
    caption: cleanCaption,
    mimetype: msg.mimetype ? String(msg.mimetype) : undefined,
    filename: msg.filename ? String(msg.filename) : undefined,
    thumbnailDataUrl,
    originalTimestamp: Number(msg.t || 0) * (Number(msg.t || 0) < 1e12 ? 1000 : 1) || Date.now()
  };

  if (msgCache.size >= MAX_CACHE) {
    const oldestKey = msgCache.keys().next().value;
    if (oldestKey) {
      msgCache.delete(oldestKey);
      msgObjById.delete(oldestKey);
    }
  }
  msgCache.set(id, entry);
  msgObjById.set(id, msg);
  const shortId = typeof msg.id?.id === 'string' ? msg.id.id : id.split('_').pop() || '';
  if (shortId) shortIdIndex.set(shortId, id);

  const isAudioMsg = type === 'audio' || type === 'ptt';
  const shouldPreCapture =
    isAudioMsg || (getStealthState().recoverDeletedMessages && (type === 'image' || type === 'video'));

  if (shouldPreCapture && !pendingCaptures.has(id) && !entry.mediaBase64) {
    const startCapture = () => {
      if (msgCache.get(id)?.mediaBase64 || pendingCaptures.has(id)) return;
      const promise = tryCaptureMedia(msg)
        .then((media) => {
          if (!media) return;
          const current = msgCache.get(id);
          if (current) {
            current.mediaBase64 = media.base64;
            current.mimetype = media.mimetype;
          }
        })
        .finally(() => {
          pendingCaptures.delete(id);
        });
      pendingCaptures.set(id, promise);
    };

    startCapture();

    // Retry at 1.5s and 4s if directPath/clientUrl/mediaKey hydrate after message arrival
    window.setTimeout(() => {
      if (!msgCache.get(id)?.mediaBase64 && msg.type !== 'revoked') {
        startCapture();
      }
    }, 1500);
    window.setTimeout(() => {
      if (!msgCache.get(id)?.mediaBase64 && msg.type !== 'revoked') {
        startCapture();
      }
    }, 4000);

    // Also capture whenever WhatsApp updates mediaData (blobUrl, mediaBlob, mediaStage, renderableUrl)
    if (typeof msg.mediaData?.on === 'function' && !msg.__wapMediaBound) {
      msg.__wapMediaBound = true;
      msg.mediaData.on('change', () => {
        if (!msgCache.get(id)?.mediaBase64 && msg.type !== 'revoked') {
          startCapture();
        }
      });
    }
  }
}

function lookupCached(rawId: string): CachedMsg | undefined {
  if (!rawId) return undefined;
  const direct = msgCache.get(rawId);
  if (direct) return direct;
  const short = rawId.split('_').pop() || rawId;
  const mappedId = shortIdIndex.get(short);
  if (mappedId) return msgCache.get(mappedId);
  return undefined;
}

async function emitRecovered(cached: CachedMsg, emit: EmitFn): Promise<void> {
  const inflight = pendingCaptures.get(cached.id);
  if (inflight && !cached.mediaBase64) {
    await Promise.race([
      inflight,
      new Promise<void>((resolve) => window.setTimeout(resolve, 4000))
    ]);
  }
  const latest = msgCache.get(cached.id) ?? cached;
  if (
    !latest.mediaBase64 &&
    (latest.type === 'audio' || latest.type === 'ptt' || latest.type === 'image' || latest.type === 'video')
  ) {
    const origMsg = msgObjById.get(cached.id);
    if (origMsg) {
      const finalMedia = await tryCaptureMedia(origMsg).catch(() => null);
      if (finalMedia) {
        latest.mediaBase64 = finalMedia.base64;
        latest.mimetype = finalMedia.mimetype;
      }
    }
  }
  emit('msg:recovered', {
    record: {
      id: latest.id,
      chatId: latest.chatId,
      chatName: latest.chatName,
      senderId: latest.senderId,
      senderName: latest.senderName,
      type: latest.type,
      body: latest.body,
      caption: latest.caption,
      mimetype: latest.mimetype,
      filename: latest.filename,
      thumbnailDataUrl: latest.thumbnailDataUrl,
      hasMediaBlob: Boolean(latest.mediaBase64),
      originalTimestamp: latest.originalTimestamp,
      deletedAt: Date.now()
    },
    mediaBase64: latest.mediaBase64
  });
}

export function startActivityAndRecoveryMonitor(emit: EmitFn): void {
  const mods = discoverModules();

  // Presence monitoring (online / typing / recording)
  if (!presenceSubscribed && typeof mods.PresenceCollection?.on === 'function') {
    presenceSubscribed = true;
    const bindPresenceModel = (p: any) => {
      if (!p || p.__wapBound || typeof p.on !== 'function') return;
      p.__wapBound = true;
      const chatId = jidToString(p.id);
      const emitPresence = () => {
        const contact = mods.ContactCollection?.get?.(p.id);
        const name = contact?.name || contact?.pushname || p.id?.user || chatId;
        const chatstate = p.chatstate?.type || p.state;
        if (chatstate === 'composing') {
          emit('activity', { chatId, name, kind: 'typing', timestamp: Date.now() });
        } else if (chatstate === 'recording') {
          emit('activity', { chatId, name, kind: 'recording', timestamp: Date.now() });
        } else if (p.isOnline) {
          emit('activity', { chatId, name, kind: 'online', timestamp: Date.now() });
        }
      };
      p.on('change:isOnline', () => {
        if (p.isOnline) emitPresence();
      });
      p.on('change:chatstate', emitPresence);
      p.chatstate?.on?.('change:type', emitPresence);
    };

    for (const p of safeModelsArray(mods.PresenceCollection)) {
      bindPresenceModel(p);
    }
    mods.PresenceCollection.on('add', bindPresenceModel);
  }

  // Capture messages when switching active chat
  if (!chatActiveSubscribed && typeof mods.ChatCollection?.on === 'function') {
    chatActiveSubscribed = true;
    const cacheChatMsgs = (chat: any) => {
      for (const m of safeModelsArray(chat?.msgs)) {
        cacheIncomingMsg(m);
      }
    };
    const active = mods.ChatCollection.getActive?.() ?? safeModelsArray(mods.ChatCollection).find((c: any) => c.active);
    if (active) cacheChatMsgs(active);
    mods.ChatCollection.on('change:active', (chat: any) => {
      if (chat?.active) cacheChatMsgs(chat);
    });
  }

  // Deleted message recovery
  if (!msgSubscribed && typeof mods.MsgCollection?.on === 'function') {
    msgSubscribed = true;
    for (const m of safeModelsArray(mods.MsgCollection)) {
      cacheIncomingMsg(m);
    }

    mods.MsgCollection.on('add', (msg: any) => {
      cacheIncomingMsg(msg);
      if (msg?.type === 'revoked' && getStealthState().recoverDeletedMessages) {
        const targetId = resolveKeyToId(msg.protocolMessageKey);
        const selfId = resolveKeyToId(msg.id);
        const cached = lookupCached(targetId) ?? lookupCached(selfId);
        if (cached) void emitRecovered(cached, emit);
      }
    });

    mods.MsgCollection.on('change:type', (msg: any) => {
      if (msg?.type !== 'revoked' || !getStealthState().recoverDeletedMessages) return;
      const targetId = resolveKeyToId(msg.protocolMessageKey);
      const selfId = resolveKeyToId(msg.id);
      const cached = lookupCached(selfId) ?? lookupCached(targetId);
      if (cached) void emitRecovered(cached, emit);
    });
  }
}
