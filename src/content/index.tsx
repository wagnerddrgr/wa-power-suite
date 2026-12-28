import { createRoot } from 'react-dom/client';
import { addAsyncMessageListener, sendRuntimeMessage } from '@shared/extApi';
import { sanitizeDeletedRecordDisplay } from '@shared/mediaUtils';
import { appendActivityLog, getSettings, onSettingsChanged } from '@shared/storage';
import type { ActivityLogEntry, ExtensionSettings } from '@shared/types';
import { saveAsset, saveCallRecording, saveDeletedMessage } from '@shared/vaultDb';
import {
  onWaEvent,
  waBridge,
  type CallRecordingSavedEvent,
  type RecoveredMsgEvent
} from './bridge';
import {
  refreshDomEnhancements,
  startDomEnhancements,
  triggerRevokedDecoration,
  updateVaultBadge
} from './domEnhancements';
import { emitOverlay } from './eventBus';
import { ContentApp } from './ui/ContentApp';
import shadowCss from './ui/shadow.css?inline';

let activeSettings: ExtensionSettings | null = null;

function syncHtmlPrivacy(settings: ExtensionSettings): void {
  const root = document.documentElement;
  const p = settings.privacy;
  root.dataset.wapBlurNames = String(Boolean(p.blurContactNames));
  root.dataset.wapBlurPhotos = String(Boolean(p.blurContactPhotos));
  root.dataset.wapBlurRecent = String(Boolean(p.blurRecentMessages));
  root.dataset.wapBlurMessages = String(Boolean(p.blurConversationMessages));
  root.dataset.wapBlurComposer = String(Boolean(p.blurMessageComposer));
  root.dataset.wapDisableCalls = String(Boolean(p.disableCalls));
  waBridge.updateStealth(p).catch(() => {});
  waBridge.updateCallRecorderConfig(settings.callRecording).catch(() => {});
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

function mountShadowUi(): void {
  if (document.getElementById('wap-shadow-host')) return;
  const host = document.createElement('div');
  host.id = 'wap-shadow-host';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = shadowCss;
  shadow.appendChild(style);

  const container = document.createElement('div');
  shadow.appendChild(container);
  document.documentElement.appendChild(host);

  createRoot(container).render(<ContentApp />);
}

async function init(): Promise<void> {
  activeSettings = await getSettings();
  syncHtmlPrivacy(activeSettings);
  mountShadowUi();
  startDomEnhancements(activeSettings);

  onSettingsChanged((next) => {
    activeSettings = next;
    syncHtmlPrivacy(next);
    refreshDomEnhancements(next);
  });

  onWaEvent('bridge:ready', () => {
    if (activeSettings) {
      waBridge.updateStealth(activeSettings.privacy).catch(() => {});
      waBridge.updateCallRecorderConfig(activeSettings.callRecording).catch(() => {});
    }
  });

  // Reverse fetch channel so MAIN world can download CDN .enc files via Background (bypassing CORS/CSP)
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== '__WAP_BG_FETCH_REQ__' || typeof data.id !== 'string') return;
    try {
      const res = await sendRuntimeMessage<{
        ok: boolean;
        base64Data?: string;
        contentType?: string;
        error?: string;
      }>({
        type: 'FETCH_BINARY_URL',
        url: String(data.url || '')
      });
      window.postMessage(
        {
          source: '__WAP_BG_FETCH_RES__',
          id: data.id,
          ok: Boolean(res?.ok),
          base64Data: res?.base64Data,
          contentType: res?.contentType,
          error: res?.error
        },
        '*'
      );
    } catch (err) {
      window.postMessage(
        {
          source: '__WAP_BG_FETCH_RES__',
          id: data.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        },
        '*'
      );
    }
  });

  onWaEvent<Omit<ActivityLogEntry, 'id'>>('activity', async (ev) => {
    if (!activeSettings) return;
    const c = activeSettings.customization;
    const isOnline = ev.kind === 'online';
    const isTypingRec = ev.kind === 'typing' || ev.kind === 'recording';
    if (isOnline && !c.notifyOnlineActivity) return;
    if (isTypingRec && !c.notifyTypingRecording) return;

    if (c.monitoredContactIds.length > 0 && !c.monitoredContactIds.includes(ev.chatId)) {
      return;
    }

    const entry: ActivityLogEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chatId: ev.chatId,
      name: ev.name,
      kind: ev.kind,
      timestamp: ev.timestamp || Date.now()
    };
    await appendActivityLog(entry).catch(() => {});

    const label =
      ev.kind === 'online'
        ? 'ficou online'
        : ev.kind === 'recording'
          ? 'está gravando áudio'
          : 'está digitando';

    emitOverlay({
      type: 'toast',
      title: ev.name,
      message: label,
      tone: 'info'
    });

    sendRuntimeMessage({
      type: 'NOTIFY_ACTIVITY',
      chatId: ev.chatId,
      name: ev.name,
      kind: ev.kind,
      sound: c.notificationSound
    }).catch(() => {});
  });

  onWaEvent<RecoveredMsgEvent>('msg:recovered', async (ev) => {
    if (!activeSettings?.privacy.recoverDeletedMessages) return;
    try {
      let media: { blob: Blob; mimetype: string; filename: string } | undefined;
      if (ev.mediaBase64) {
        const mime = ev.record.mimetype || 'application/octet-stream';
        media = {
          blob: base64ToBlob(ev.mediaBase64, mime),
          mimetype: mime,
          filename: ev.record.filename || `recuperada-${ev.record.type}-${Date.now()}`
        };
      }
      await saveDeletedMessage(ev.record, media);
      updateVaultBadge().catch(() => {});
      triggerRevokedDecoration(ev.record.id);
      const clean = sanitizeDeletedRecordDisplay(ev.record);
      emitOverlay({
        type: 'toast',
        title: 'Mensagem apagada recuperada',
        message: `${ev.record.chatName}: ${clean.text || `[${ev.record.type}]`}`,
        tone: 'info'
      });
    } catch (err) {
      console.warn('[WA Power Suite] Erro ao salvar mensagem recuperada:', err);
    }
  });

  onWaEvent<CallRecordingSavedEvent>('call:recording_saved', async (ev) => {
    try {
      if (ev.base64Data) {
        const blob = base64ToBlob(ev.base64Data, ev.record.mimetype || 'audio/webm');
        await saveCallRecording(ev.record, blob);
      }
      emitOverlay({
        type: 'toast',
        title: `Gravação de ${ev.record.kind === 'video' ? 'vídeo' : 'voz'} salva`,
        message: ev.downloaded
          ? `Salva em Downloads e no cofre: ${ev.record.filename}`
          : `Salva no cofre: ${ev.record.filename}`,
        tone: 'success'
      });
    } catch (err) {
      console.warn('[WA Power Suite] Erro ao salvar gravação:', err);
    }
  });

  addAsyncMessageListener(async (msg) => {
    switch (msg?.type) {
      case 'GET_EXPORT_SNAPSHOT': {
        const snapshot = await waBridge.getExportSnapshot();
        return { ok: true, snapshot };
      }
      case 'OPEN_VAULT_MODAL': {
        emitOverlay({ type: 'open_vault' });
        return { ok: true };
      }
      case 'OPEN_CALL_RECORDINGS_MODAL': {
        emitOverlay({ type: 'open_call_recordings' });
        return { ok: true };
      }
      case 'SAVE_WALLPAPER_DATA_URL': {
        if (typeof msg.dataUrl === 'string' && msg.dataUrl) {
          await saveAsset('wallpaper', msg.dataUrl, msg.mimeType || 'image/jpeg');
        }
        if (activeSettings) refreshDomEnhancements(activeSettings);
        return { ok: true };
      }
      case 'PING_CONTENT': {
        return { ok: true, ready: true };
      }
      default:
        return { ok: false, error: 'Comando não reconhecido no content script.' };
    }
  });
}

init().catch((err) => console.error('[WA Power Suite] Init error:', err));
