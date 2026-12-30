import {
  addAsyncMessageListener,
  createBrowserNotification,
  getExtApi,
  openSidebarFromBackground
} from '@shared/extApi';
import { getSettings, onSettingsChanged, getTasks } from '@shared/storage';
import type { AiAssistAction, TaskItem } from '@shared/types';
import {
  closeAacSession,
  encodeAacChunk,
  flushAacSession,
  initAacSession
} from './aacEncoderService';
import {
  closeMp3Session,
  encodeMp3Chunk,
  flushMp3Session,
  initMp3Session
} from './mp3EncoderService';
import { runAiAssistant, transcribeAudio, translateText } from './aiService';
import { UPDATE_ALARM_NAME, checkForUpdates, scheduleUpdateAlarm } from './updateChecker';

const TASK_ALARM_PREFIX = 'wap-task:';
const activityCooldown = new Map<string, number>();
const ext = getExtApi()!;

async function reloadOpenWhatsAppTabs(): Promise<void> {
  const tabs = await ext.tabs.query({ url: 'https://web.whatsapp.com/*' });
  for (const tab of tabs) {
    if (typeof tab.id === 'number') {
      await ext.tabs.reload(tab.id).catch(() => {});
    }
  }
}

ext.runtime.onInstalled.addListener((details) => {
  scheduleUpdateAlarm().catch(console.error);
  if (details?.reason === 'install' || details?.reason === 'update') {
    reloadOpenWhatsAppTabs().catch(console.error);
  }
});

ext.runtime.onStartup.addListener(() => {
  scheduleUpdateAlarm().catch(console.error);
});

onSettingsChanged(() => {
  scheduleUpdateAlarm().catch(console.error);
});

ext.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === UPDATE_ALARM_NAME) {
    await checkForUpdates(false);
    return;
  }

  if (alarm.name.startsWith(TASK_ALARM_PREFIX)) {
    const taskId = alarm.name.slice(TASK_ALARM_PREFIX.length);
    const tasks = await getTasks();
    const task = tasks.find((t) => t.id === taskId && !t.done);
    if (!task) return;
    await createBrowserNotification(`wap-task-notif-${taskId}`, {
      title: `Lembrete de Tarefa${task.chatName ? ` • ${task.chatName}` : ''}`,
      message: task.title + (task.description ? `\n${task.description}` : '')
    });
  }
});

async function findWhatsAppTab(): Promise<chrome.tabs.Tab | undefined> {
  const active = await ext.tabs.query({
    url: 'https://web.whatsapp.com/*',
    active: true,
    currentWindow: true
  });
  if (active[0]) return active[0];
  const any = await ext.tabs.query({ url: 'https://web.whatsapp.com/*' });
  return any[0];
}

addAsyncMessageListener(async (message, sender) => {
  switch (message?.type) {
    case 'AI_ASSIST': {
      const settings = await getSettings();
      const text = await runAiAssistant(settings.ai, {
        action: message.action as AiAssistAction,
        draftText: message.draftText,
        customPrompt: message.customPrompt,
        recentMessages: message.recentMessages
      });
      return { ok: true, text };
    }

    case 'TRANSCRIBE_AUDIO': {
      const settings = await getSettings();
      const res = await transcribeAudio(settings.ai, {
        base64Data: message.base64Data,
        mimeType: message.mimeType
      });
      return { ok: true, ...res };
    }

    case 'TRANSLATE_TEXT': {
      const settings = await getSettings();
      const res = await translateText(settings.ai, {
        text: message.text,
        targetLang: message.targetLang
      });
      return { ok: true, ...res };
    }

    case 'NOTIFY_ACTIVITY': {
      const key = `${message.chatId}:${message.kind}`;
      const now = Date.now();
      const last = activityCooldown.get(key) ?? 0;
      if (now - last < 20_000) {
        return { ok: true, skipped: true };
      }
      activityCooldown.set(key, now);
      const label =
        message.kind === 'online'
          ? 'ficou online'
          : message.kind === 'recording'
            ? 'está gravando um áudio'
            : 'está digitando';
      await createBrowserNotification(`wap-act-${now}-${Math.random().toString(36).slice(2, 6)}`, {
        title: message.name || 'Contato WhatsApp',
        message: `${message.name || 'Um contato'} ${label}.`,
        silent: !message.sound
      });
      return { ok: true };
    }

    case 'NOTIFY_GENERIC': {
      await createBrowserNotification(`wap-gen-${Date.now()}`, {
        title: message.title || 'WA Power Suite',
        message: message.message || ''
      });
      return { ok: true };
    }

    case 'SCHEDULE_TASK_ALARM': {
      const task = message.task as TaskItem;
      if (task?.id && task?.dueAt && task.dueAt > Date.now()) {
        await ext.alarms.clear(`${TASK_ALARM_PREFIX}${task.id}`);
        ext.alarms.create(`${TASK_ALARM_PREFIX}${task.id}`, { when: task.dueAt });
      }
      return { ok: true };
    }

    case 'CANCEL_TASK_ALARM': {
      if (message.taskId) {
        await ext.alarms.clear(`${TASK_ALARM_PREFIX}${message.taskId}`);
      }
      return { ok: true };
    }

    case 'CHECK_UPDATES': {
      const state = await checkForUpdates(Boolean(message.manual));
      return { ok: true, state };
    }

    case 'DOWNLOAD_UPDATE': {
      if (!message.url) throw new Error('URL de download inválida.');
      const downloadId = await ext.downloads.download({
        url: String(message.url),
        saveAs: true
      });
      return { ok: true, downloadId };
    }

    case 'DOWNLOAD_CALL_RECORDING': {
      if (!message.dataUrl || !message.filename) {
        throw new Error('Dados inválidos para download da gravação.');
      }
      const downloadId = await ext.downloads.download({
        url: String(message.dataUrl),
        filename: String(message.filename),
        saveAs: false
      });
      return { ok: true, downloadId };
    }

    case 'AAC_ENC_INIT': {
      const res = await initAacSession(
        Number(message.sampleRate) || 48000,
        Number(message.channels) || 1,
        Number(message.bitrateKbps) || 128
      );
      return { ok: true, ...res };
    }

    case 'AAC_ENC_CHUNK': {
      const adtsBase64 = await encodeAacChunk(
        String(message.sessionId || ''),
        String(message.pcmBase64 || '')
      );
      return { ok: true, adtsBase64 };
    }

    case 'AAC_ENC_FLUSH': {
      const adtsBase64 = await flushAacSession(String(message.sessionId || ''));
      return { ok: true, adtsBase64 };
    }

    case 'AAC_ENC_CLOSE': {
      closeAacSession(String(message.sessionId || ''));
      return { ok: true };
    }

    case 'MP3_ENC_INIT': {
      const res = await initMp3Session(
        Number(message.sampleRate) || 48000,
        Number(message.channels) || 1,
        Number(message.bitrateKbps) || 96,
        Number(message.totalFrames) || undefined
      );
      return { ok: true, ...res };
    }

    case 'MP3_ENC_CHUNK': {
      const mp3Base64 = await encodeMp3Chunk(
        String(message.sessionId || ''),
        String(message.pcmBase64 || '')
      );
      return { ok: true, mp3Base64 };
    }

    case 'MP3_ENC_FLUSH': {
      const res = await flushMp3Session(String(message.sessionId || ''));
      return { ok: true, ...res };
    }

    case 'MP3_ENC_CLOSE': {
      closeMp3Session(String(message.sessionId || ''));
      return { ok: true };
    }

    case 'FETCH_BINARY_URL': {
      const url = String(message.url || '');
      if (!url.startsWith('https://')) {
        throw new Error('URL inválida para download binário.');
      }
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ao baixar mídia.`);
      }
      const maxBytes = 35 * 1024 * 1024;
      const cl = Number(res.headers.get('content-length') || 0);
      if (cl > maxBytes) {
        throw new Error('Arquivo excede o limite de 35 MB.');
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
        throw new Error('Tamanho de mídia inválido.');
      }
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return {
        ok: true,
        base64Data: btoa(binary),
        contentType: res.headers.get('content-type') || 'application/octet-stream'
      };
    }

    case 'OPEN_SIDEPANEL': {
      const tabId = sender.tab?.id ?? (await findWhatsAppTab())?.id;
      await openSidebarFromBackground(tabId);
      return { ok: true };
    }

    case 'RELAY_TO_WA_TAB': {
      const tab = await findWhatsAppTab();
      if (!tab?.id) {
        return {
          ok: false,
          error: 'Nenhuma aba do WhatsApp Web aberta. Abra web.whatsapp.com e tente novamente.'
        };
      }
      const response = await ext.tabs.sendMessage(tab.id, message.payload);
      return response;
    }

    default:
      return { ok: false, error: `Mensagem desconhecida: ${String(message?.type)}` };
  }
});
