import type {
  ActiveChatInfo,
  CallRecordingRecord,
  CallRecordingSettings,
  CallStatePayload,
  DeletedMessageRecord,
  PrivacySettings,
  WaExportSnapshot
} from '@shared/types';

const RPC_REQ = '__WAP_RPC_REQ__';
const RPC_RES = '__WAP_RPC_RES__';
const EVENT_MSG = '__WAP_EVENT__';

type PendingEntry = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: number;
};

const pending = new Map<string, PendingEntry>();
const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

let listenerInstalled = false;

function ensureListener(): void {
  if (listenerInstalled) return;
  listenerInstalled = true;
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data) return;

    if (data.source === RPC_RES && typeof data.id === 'string') {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      window.clearTimeout(entry.timer);
      if (data.ok) {
        entry.resolve(data.result);
      } else {
        entry.reject(new Error(data.error || 'Erro desconhecido no bridge do WhatsApp Web.'));
      }
      return;
    }

    if (data.source === EVENT_MSG && typeof data.event === 'string') {
      const listeners = eventListeners.get(data.event);
      if (listeners) {
        for (const fn of listeners) fn(data.payload);
      }
    }
  });
}

export function callWa<T = unknown>(method: string, params?: unknown, timeoutMs = 15000): Promise<T> {
  ensureListener();
  const id = `wap-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timeout aguardando resposta de "${method}".`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
      timer
    });
    window.postMessage({ source: RPC_REQ, id, method, params }, '*');
  });
}

export function onWaEvent<T = unknown>(event: string, cb: (payload: T) => void): () => void {
  ensureListener();
  if (!eventListeners.has(event)) {
    eventListeners.set(event, new Set());
  }
  const set = eventListeners.get(event)!;
  const wrapped = (p: unknown) => cb(p as T);
  set.add(wrapped);
  return () => set.delete(wrapped);
}

export const waBridge = {
  updateStealth: (privacy: Partial<PrivacySettings>) => callWa<boolean>('updateStealth', privacy, 5000),
  getExportSnapshot: () => callWa<WaExportSnapshot>('getExportSnapshot', undefined, 30000),
  getActiveChatInfo: () => callWa<ActiveChatInfo | null>('getActiveChatInfo', undefined, 8000),
  sendTextToActiveChat: (text: string) => callWa<boolean>('sendTextToActiveChat', { text }, 8000),
  togglePinActiveChat: () => callWa<{ pinned: boolean }>('togglePinActiveChat', undefined, 8000),
  toggleReadUnreadActiveChat: () => callWa<{ unread: boolean }>('toggleReadUnreadActiveChat', undefined, 8000),
  openChatByPhone: (phone: string, text?: string) => callWa<boolean>('openChatByPhone', { phone, text }, 10000),
  downloadMediaForMsg: (msgId: string) =>
    callWa<{ base64Data: string; mimeType: string; filename: string }>('downloadMediaForMsg', { msgId }, 25000),
  getCurrentStatusMedia: () =>
    callWa<{ base64Data: string; mimeType: string; filename: string }>('getCurrentStatusMedia', undefined, 15000),
  getTrackedBlobByUrl: (url: string) =>
    callWa<{ base64Data: string; mimeType: string } | null>('getTrackedBlobByUrl', { url }, 8000),
  updateCallRecorderConfig: (cfg: Partial<CallRecordingSettings>) =>
    callWa<boolean>('updateCallRecorderConfig', cfg, 5000),
  getCallState: () => callWa<CallStatePayload>('getCallState', undefined, 5000),
  startCallRecording: (options?: { recordVideo?: boolean }) =>
    callWa<CallStatePayload>('startCallRecording', options, 10000),
  stopCallRecording: () => callWa<CallStatePayload>('stopCallRecording', undefined, 15000)
};

export type RecoveredMsgEvent = {
  record: DeletedMessageRecord;
  mediaBase64?: string;
};

export type CallRecordingSavedEvent = {
  record: CallRecordingRecord;
  base64Data?: string;
  downloaded?: boolean;
  shouldDownload?: boolean;
};
