import type { ExtensionSettings, QuickReply } from './types';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  privacy: {
    recoverDeletedMessages: true,
    blurContactNames: false,
    blurContactPhotos: false,
    blurRecentMessages: false,
    blurConversationMessages: false,
    blurMessageComposer: false,
    hideTypingStatus: false,
    hideRecordingStatus: false,
    viewStatusSilently: false,
    playAudioPrivately: false,
    disableReadReceipts: false,
    hideOnlineStatus: false,
    disableCalls: false,
    hideTabUnreadCount: false
  },
  customization: {
    notifyOnlineActivity: false,
    notifyTypingRecording: false,
    notificationSound: true,
    monitoredContactIds: [],
    preventChatListJump: false,
    keepSearchResultsOnReply: false,
    wallpaper: {
      enabled: false,
      sourceType: 'none',
      url: '',
      opacity: 0.35,
      blur: 0,
      fit: 'cover'
    }
  },
  buttons: {
    likeButton: true,
    aiAssistantButton: true,
    pinChatButton: true,
    newChatButton: true,
    markReadUnreadButton: true,
    transcribeAudioButton: true,
    translateMessageButton: true,
    downloadStatusButton: true,
    quickRepliesButton: true,
    addTaskButton: true,
    saveContactButton: true,
    chatInfoButton: true
  },
  ai: {
    provider: 'gemini',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    openaiApiKey: '',
    openaiModel: 'gpt-4o-mini',
    openaiWhisperModel: 'whisper-1',
    translationEngine: 'google_free',
    translationTargetLang: 'pt-BR',
    customSystemPrompt:
      'Você é um assistente de respostas para WhatsApp. Seja objetivo, natural, educado e responda no mesmo idioma da conversa.'
  },
  update: {
    enabled: true,
    sourceType: 'github',
    githubRepo: 'wagnerddrgr/wa-power-suite',
    customJsonUrl: '',
    checkIntervalHours: 12
  },
  callRecording: {
    enabled: true,
    autoRecord: false,
    recordVideo: true,
    autoDownloadOnEnd: true,
    videoQuality: 'auto'
  }
};

export const DEFAULT_QUICK_REPLIES: QuickReply[] = [
  {
    id: 'qr-saudacao',
    title: 'Saudação rápida',
    shortcut: '/oi',
    body: 'Olá! Tudo bem? Como posso te ajudar hoje?',
    createdAt: 1700000000000
  },
  {
    id: 'qr-retorno',
    title: 'Retorno em breve',
    shortcut: '/ja',
    body: 'Recebi sua mensagem! Já estou verificando e te retorno em instantes.',
    createdAt: 1700000000001
  },
  {
    id: 'qr-obrigado',
    title: 'Agradecimento',
    shortcut: '/obg',
    body: 'Muito obrigado pelo contato! Qualquer dúvida estou à disposição.',
    createdAt: 1700000000002
  }
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function mergeSettings(partial?: Partial<ExtensionSettings> | Record<string, unknown>): ExtensionSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!isPlainObject(partial)) return base;

  const deepMerge = (target: Record<string, unknown>, source: Record<string, unknown>) => {
    for (const key of Object.keys(source)) {
      const sv = source[key];
      const tv = target[key];
      if (isPlainObject(sv) && isPlainObject(tv)) {
        deepMerge(tv, sv);
      } else if (sv !== undefined) {
        target[key] = Array.isArray(sv) ? [...sv] : sv;
      }
    }
  };

  deepMerge(base as unknown as Record<string, unknown>, partial as Record<string, unknown>);
  return base;
}
