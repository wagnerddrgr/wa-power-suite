import type { CallRecordingSettings, PrivacySettings } from '@shared/types';
import {
  downloadMediaForMsg,
  getActiveChatInfo,
  getCurrentStatusMedia,
  openChatByPhone,
  sendTextToActiveChat,
  togglePinActiveChat,
  toggleReadUnreadActiveChat
} from './waActions';
import { startActivityAndRecoveryMonitor } from './waActivityMonitor';
import {
  getCallState,
  installCallRecorderHooks,
  startCallRecording,
  stopCallRecording,
  updateCallRecorderConfig
} from './waCallRecorder';
import { getTrackedBlobByUrl, installAudioBlobCapture } from './waMedia';
import { applyStealthPatches, updateStealthConfig } from './waStealth';
import { getExportSnapshot } from './waStore';

const RPC_REQ = '__WAP_RPC_REQ__';
const RPC_RES = '__WAP_RPC_RES__';
const EVENT_MSG = '__WAP_EVENT__';

function emit(event: string, payload: unknown): void {
  window.postMessage({ source: EVENT_MSG, event, payload }, '*');
}

function handleRpc(method: string, params: unknown): Promise<unknown> {
  const p = (params ?? {}) as Record<string, unknown>;
  switch (method) {
    case 'updateStealth':
      updateStealthConfig(p as Partial<PrivacySettings>);
      return Promise.resolve(true);
    case 'getExportSnapshot':
      return getExportSnapshot();
    case 'getActiveChatInfo':
      return getActiveChatInfo();
    case 'sendTextToActiveChat':
      return sendTextToActiveChat(String(p.text ?? ''));
    case 'togglePinActiveChat':
      return togglePinActiveChat();
    case 'toggleReadUnreadActiveChat':
      return toggleReadUnreadActiveChat();
    case 'openChatByPhone':
      return openChatByPhone(String(p.phone ?? ''), typeof p.text === 'string' ? p.text : undefined);
    case 'downloadMediaForMsg':
      return downloadMediaForMsg(String(p.msgId ?? ''));
    case 'getCurrentStatusMedia':
      return getCurrentStatusMedia();
    case 'getTrackedBlobByUrl':
      return getTrackedBlobByUrl(String(p.url ?? ''));
    case 'updateCallRecorderConfig':
      updateCallRecorderConfig(p as Partial<CallRecordingSettings>);
      return Promise.resolve(true);
    case 'getCallState':
      return Promise.resolve(getCallState());
    case 'startCallRecording':
      return startCallRecording({
        recordVideo: typeof p.recordVideo === 'boolean' ? p.recordVideo : undefined
      });
    case 'stopCallRecording':
      return stopCallRecording('manual').then(() => getCallState());
    case 'ping':
      return Promise.resolve({ ready: true });
    default:
      return Promise.reject(new Error(`Método RPC desconhecido: ${method}`));
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== RPC_REQ) return;

  const { id, method, params } = data as { id: string; method: string; params?: unknown };
  handleRpc(method, params)
    .then((result) => {
      window.postMessage({ source: RPC_RES, id, ok: true, result }, '*');
    })
    .catch((err) => {
      window.postMessage(
        {
          source: RPC_RES,
          id,
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        },
        '*'
      );
    });
});

// Retry stealth patching and activity monitoring while WhatsApp Web finishes booting
let attempts = 0;
const bootstrapTimer = window.setInterval(() => {
  attempts += 1;
  applyStealthPatches();
  startActivityAndRecoveryMonitor(emit);
  if (attempts >= 45) {
    window.clearInterval(bootstrapTimer);
  }
}, 2000);

installAudioBlobCapture();
installCallRecorderHooks(emit);
applyStealthPatches();
startActivityAndRecoveryMonitor(emit);
emit('bridge:ready', { at: Date.now() });
