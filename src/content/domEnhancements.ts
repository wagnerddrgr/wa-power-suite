import { sendRuntimeMessage } from '@shared/extApi';
import { extractMsgShortId, sanitizeDeletedRecordDisplay } from '@shared/mediaUtils';
import { saveWaTheme, type WaTheme } from '@shared/storage';
import type { DeletedMessageType, ExtensionSettings } from '@shared/types';
import {
  countUnreadDeletedMessages,
  findDeletedMessageByAnyId,
  getAsset,
  getDeletedMediaBlob,
  getTranscript,
  markDeletedMessagesViewed,
  saveDeletedMessage,
  saveTranscript
} from '@shared/vaultDb';
import { waBridge } from './bridge';
import { ensureMenuNotClipped, findOpenMessageMenu } from './contextMenuHelper';
import { emitOverlay } from './eventBus';

let currentSettings: ExtensionSettings | null = null;
let domObserver: MutationObserver | null = null;
let injectTimer: number | null = null;
let cachedWallpaperObjectUrl: string | null = null;
let lastPersistedTheme: WaTheme | null = null;
let settingsDelegateBound = false;
let lastSettingsOpenAt = 0;
const WAP_INSTANCE_ID = `wap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

function triggerOpenSettings(): void {
  const now = Date.now();
  if (now - lastSettingsOpenAt < 250) return;
  lastSettingsOpenAt = now;
  emitOverlay({ type: 'open_settings' });
}

function bindSettingsButtonDelegate(): void {
  if (settingsDelegateBound) return;
  settingsDelegateBound = true;

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (!target?.closest?.('#wap-settings-btn')) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      triggerOpenSettings();
    },
    true
  );

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      if (!target?.closest?.('#wap-settings-btn')) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      triggerOpenSettings();
    },
    true
  );
}

// Layer 2 DOM recovery cache (backs up visible messages in case Store misses revoke)
interface DomMsgSnapshot {
  id: string;
  chatId: string;
  chatName: string;
  senderName: string;
  type: DeletedMessageType;
  body: string;
  mediaUrl?: string;
  timestamp: number;
}
const domMsgSnapshotCache = new Map<string, DomMsgSnapshot>();
const MAX_DOM_CACHE = 800;

// Scroll lock state (preventChatListJump)
let scrollLockTarget: number | null = null;
let scrollLockUntil = 0;
let scrollListenersBound = false;

// Search persistence state (keepSearchResultsOnReply)
let savedSearchQuery = '';
let searchListenersBound = false;

// Message context menu state (for "Traduzir mensagem")
let lastContextMsgEl: HTMLElement | null = null;
let lastContextMsgText = '';
let lastContextMsgAt = 0;
let lastHoveredBubble: HTMLElement | null = null;
let ctxMenuTimer: number | null = null;
let contextListenersBound = false;

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function sendBgMessage<T = unknown>(msg: Record<string, unknown>): Promise<T> {
  const res = await sendRuntimeMessage<{ ok: boolean; error?: string } & T>(msg);
  if (!res?.ok) {
    throw new Error(res?.error || 'Falha na comunicação com o background.');
  }
  return res;
}

export async function applyWallpaper(settings: ExtensionSettings): Promise<void> {
  const root = document.documentElement;
  const wp = settings.customization.wallpaper;
  if (!wp.enabled || wp.sourceType === 'none') {
    root.dataset.wapWallpaper = 'false';
    root.style.removeProperty('--wap-wallpaper-url');
    return;
  }

  let cssUrl = '';
  if (wp.sourceType === 'url' && wp.url.trim()) {
    cssUrl = `url("${wp.url.trim().replace(/"/g, '%22')}")`;
  } else if (wp.sourceType === 'upload') {
    if (wp.url && wp.url.startsWith('data:')) {
      cssUrl = `url("${wp.url}")`;
    } else {
      const asset = await getAsset('wallpaper').catch(() => undefined);
      if (asset?.data instanceof Blob) {
        if (cachedWallpaperObjectUrl) URL.revokeObjectURL(cachedWallpaperObjectUrl);
        cachedWallpaperObjectUrl = URL.createObjectURL(asset.data);
        cssUrl = `url("${cachedWallpaperObjectUrl}")`;
      } else if (typeof asset?.data === 'string') {
        cssUrl = `url("${asset.data}")`;
      }
    }
  }

  if (!cssUrl) {
    root.dataset.wapWallpaper = 'false';
    return;
  }

  root.dataset.wapWallpaper = 'true';
  root.style.setProperty('--wap-wallpaper-url', cssUrl);
  root.style.setProperty('--wap-wallpaper-opacity', String(Math.max(0.05, Math.min(1, wp.opacity ?? 0.35))));
  root.style.setProperty('--wap-wallpaper-blur', `${Math.max(0, Math.min(20, wp.blur ?? 0))}px`);
  root.style.setProperty('--wap-wallpaper-fit', wp.fit === 'contain' ? 'contain' : 'cover');
}

const ICONS = {
  sparkles:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3v4M21 5h-4M5 17v2M6 18H4"/></svg>',
  bolt:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  boltSolid:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>',
  thumbsUp:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v11"/><path d="M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88z"/></svg>',
  plusChat:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/></svg>',
  archiveRestore:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M9 14l3-3 3 3"/><path d="M12 11v6"/></svg>',
  micText:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
  globe:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  disc:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/></svg>',
  panel:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg>',
  pin:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
  checkDouble:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg>',
  checkSquare:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  userPlus:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>',
  info:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
} as const;

function detectWaTheme(): WaTheme {
  const root = document.documentElement;
  const body = document.body;
  if (body?.classList.contains('dark') || root.classList.contains('dark')) {
    return 'dark';
  }
  const probe =
    (document.querySelector('#side, #app, header') as HTMLElement | null) ?? body;
  if (probe) {
    const bg = window.getComputedStyle(probe).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    if (match) {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      const a = match[4] !== undefined ? Number(match[4]) : 1;
      if (a > 0.1) {
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return luminance < 0.5 ? 'dark' : 'light';
      }
    }
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function syncWaTheme(): void {
  const theme = detectWaTheme();
  document.documentElement.dataset.wapTheme = theme;
  const shadowHost = document.getElementById('wap-shadow-host');
  if (shadowHost) shadowHost.dataset.wapTheme = theme;
  if (theme !== lastPersistedTheme) {
    lastPersistedTheme = theme;
    saveWaTheme(theme).catch(() => {});
  }
}

export async function updateVaultBadge(): Promise<void> {
  const btn = document.getElementById('wap-vault-btn');
  if (!btn) return;
  const count = await countUnreadDeletedMessages().catch(() => 0);
  const label =
    count > 0
      ? `Cofre de mensagens apagadas (${count} ${count === 1 ? 'novo item' : 'novos itens'})`
      : 'Cofre de mensagens apagadas recuperadas';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  let badge = btn.querySelector('.wap-vault-badge') as HTMLElement | null;
  if (count <= 0) {
    badge?.remove();
    return;
  }
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'wap-vault-badge';
    btn.appendChild(badge);
  }
  badge.textContent = count > 99 ? '99+' : String(count);
}

function makeIconBtn(svgMarkup: string, title: string, extraClass: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `wap-native-btn ${extraClass}`.trim();
  btn.innerHTML = svgMarkup;
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.addEventListener('mousedown', (e) => {
    // Keep focus inside the message composer when clicking inline action buttons
    e.preventDefault();
  });
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    onClick();
  });
  return btn;
}

function findSearchInput(): HTMLElement | null {
  return document.querySelector(
    '#side div[contenteditable="true"], #side input[type="text"], #side input[aria-label*="Pesquisar" i], #side input[aria-label*="Search" i]'
  ) as HTMLElement | null;
}

function getSearchValue(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
  return el.textContent || '';
}

function setSearchValue(el: HTMLElement, value: string): void {
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  document.execCommand('selectAll', false);
  document.execCommand('insertText', false, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
}

function triggerPostSendGuards(): void {
  // 1) Prevent chat list jump
  if (currentSettings?.customization.preventChatListJump) {
    const pane = document.querySelector('#pane-side') as HTMLElement | null;
    if (pane) {
      scrollLockTarget = pane.scrollTop;
      scrollLockUntil = Date.now() + 700;
      const keep = () => {
        if (scrollLockTarget === null || Date.now() > scrollLockUntil) {
          scrollLockTarget = null;
          return;
        }
        if (Math.abs(pane.scrollTop - scrollLockTarget) > 2) {
          pane.scrollTop = scrollLockTarget;
        }
        requestAnimationFrame(keep);
      };
      requestAnimationFrame(keep);
    }
  }

  // 2) Keep search results on reply
  if (currentSettings?.customization.keepSearchResultsOnReply && savedSearchQuery) {
    const queryToRestore = savedSearchQuery;
    setTimeout(() => {
      const searchEl = findSearchInput();
      if (searchEl && !getSearchValue(searchEl).trim() && savedSearchQuery === queryToRestore) {
        setSearchValue(searchEl, queryToRestore);
      }
    }, 180);
  }
}

function bindSendAndScrollListeners(): void {
  if (!scrollListenersBound) {
    scrollListenersBound = true;
    // Cancel scroll lock immediately on user scroll
    const release = () => {
      scrollLockTarget = null;
    };
    document.addEventListener('wheel', release, { passive: true, capture: true });
    document.addEventListener('touchstart', release, { passive: true, capture: true });

    // Capture Enter in composer or Send button click
    document.addEventListener(
      'keydown',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (e.key === 'Enter' && !e.shiftKey && target.closest('#main footer div[contenteditable="true"]')) {
          triggerPostSendGuards();
        }
        if (e.key === 'Escape' && target.closest('#side')) {
          savedSearchQuery = '';
        }
      },
      true
    );

    document.addEventListener(
      'click',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (
          target.closest('#main footer button[aria-label*="Enviar" i], #main footer button[aria-label*="Send" i]') ||
          target.closest('#main footer span[data-icon="send"]')
        ) {
          triggerPostSendGuards();
        }
        if (target.closest('#side button[aria-label*="Limpar" i], #side button[aria-label*="Clear" i], #side span[data-icon="back"]')) {
          savedSearchQuery = '';
        }
      },
      true
    );
  }

  if (!searchListenersBound) {
    searchListenersBound = true;
    document.addEventListener(
      'input',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target || !target.closest('#side')) return;
        const val = getSearchValue(target).trim();
        savedSearchQuery = val;
      },
      true
    );
  }
}

function findSideTopHeaderPlacement(): { container: HTMLElement; beforeEl: HTMLElement | null } | null {
  const side = document.querySelector('#side') as HTMLElement | null;
  if (!side) return null;
  const sideRect = side.getBoundingClientRect();
  if (sideRect.width < 150) return null;

  const searchRoot = side.parentElement ?? side;
  const buttons = Array.from(searchRoot.querySelectorAll('button, [role="button"]')) as HTMLElement[];

  const topRightBtns = buttons
    .filter((btn) => {
      if (btn.closest('#wap-side-toolbar') || btn.closest('#main')) return false;
      const rect = btn.getBoundingClientRect();
      return (
        rect.width > 12 &&
        rect.height > 12 &&
        rect.top >= 0 &&
        rect.top < 78 &&
        rect.left >= sideRect.left + sideRect.width * 0.45 &&
        rect.right <= sideRect.right + 16
      );
    })
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

  const menuBtn = topRightBtns[0];
  if (!menuBtn) return null;

  // Walk up from menuBtn to find the horizontal flex topRow spanning the #side column
  let cur: HTMLElement | null = menuBtn.parentElement;
  while (cur && cur !== document.body) {
    const style = window.getComputedStyle(cur);
    const rowRect = cur.getBoundingClientRect();
    if (
      style.display.includes('flex') &&
      !style.flexDirection.startsWith('column') &&
      rowRect.left >= sideRect.left - 16 &&
      rowRect.width >= sideRect.width * 0.7 &&
      rowRect.height < 110
    ) {
      let rightSlot: HTMLElement = menuBtn;
      while (rightSlot.parentElement && rightSlot.parentElement !== cur) {
        rightSlot = rightSlot.parentElement;
      }
      if (rightSlot.parentElement === cur) {
        return { container: cur, beforeEl: rightSlot };
      }
    }
    cur = cur.parentElement;
  }

  return null;
}

function injectSideHeaderButtons(): void {
  if (!currentSettings) return;
  const placement = findSideTopHeaderPlacement();
  if (!placement) return;

  const existing = document.getElementById('wap-side-toolbar');
  if (existing) {
    if (existing.dataset.wapInstance !== WAP_INSTANCE_ID) {
      // Remove stale DOM left over from a previous extension reload
      existing.remove();
    } else if (existing.parentElement === placement.container) {
      // Never reparent an already-mounted toolbar (reparenting cancels clicks during hover/mousedown)
      return;
    } else {
      if (placement.beforeEl && placement.beforeEl.parentElement === placement.container) {
        placement.container.insertBefore(existing, placement.beforeEl);
      } else {
        placement.container.appendChild(existing);
      }
      return;
    }
  }

  const group = document.createElement('div');
  group.id = 'wap-side-toolbar';
  group.className = 'wap-side-toolbar';
  group.dataset.wapInstance = WAP_INSTANCE_ID;

  if (currentSettings.buttons.newChatButton) {
    group.appendChild(
      makeIconBtn(ICONS.plusChat, 'Iniciar nova conversa com não contato', '', () => {
        emitOverlay({ type: 'open_new_chat' });
      })
    );
  }

  const vaultBtn = makeIconBtn(
    ICONS.archiveRestore,
    'Cofre de mensagens apagadas recuperadas',
    'wap-vault-btn',
    () => {
      emitOverlay({ type: 'open_vault' });
    }
  );
  vaultBtn.id = 'wap-vault-btn';
  group.appendChild(vaultBtn);

  if (currentSettings.callRecording?.enabled) {
    group.appendChild(
      makeIconBtn(ICONS.disc, 'Gravações de chamadas de voz e vídeo', '', () => {
        emitOverlay({ type: 'open_call_recordings' });
      })
    );
  }

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.id = 'wap-settings-btn';
  settingsBtn.className = 'wap-brand-btn';
  settingsBtn.title = 'Abrir configurações do WA Power Suite';
  settingsBtn.setAttribute('aria-label', 'Abrir configurações do WA Power Suite');
  settingsBtn.innerHTML = `${ICONS.boltSolid}<span>WA</span>`;
  settingsBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    triggerOpenSettings();
  });
  group.appendChild(settingsBtn);

  if (placement.beforeEl && placement.beforeEl.parentElement === placement.container) {
    placement.container.insertBefore(group, placement.beforeEl);
  } else {
    placement.container.appendChild(group);
  }

  updateVaultBadge().catch(() => {});
}

function injectChatHeaderButtons(): void {
  if (!currentSettings) return;
  const header = document.querySelector('#main header') as HTMLElement | null;
  if (!header) return;
  if (document.getElementById('wap-header-toolbar')) return;

  const b = currentSettings.buttons;
  if (!b.pinChatButton && !b.markReadUnreadButton && !b.addTaskButton && !b.saveContactButton && !b.chatInfoButton) {
    return;
  }

  const group = document.createElement('div');
  group.id = 'wap-header-toolbar';
  group.className = 'wap-toolbar-group';

  if (b.pinChatButton) {
    group.appendChild(
      makeIconBtn(ICONS.pin, 'Fixar / Desafixar Conversa', '', async () => {
        try {
          const res = await waBridge.togglePinActiveChat();
          emitOverlay({
            type: 'toast',
            title: res.pinned ? 'Conversa fixada' : 'Conversa desafixada',
            tone: 'success'
          });
        } catch (err) {
          emitOverlay({
            type: 'toast',
            title: 'Erro ao fixar',
            message: err instanceof Error ? err.message : String(err),
            tone: 'error'
          });
        }
      })
    );
  }

  if (b.markReadUnreadButton) {
    group.appendChild(
      makeIconBtn(ICONS.checkDouble, 'Marcar Conversa como Lida / Não Lida', '', async () => {
        try {
          const res = await waBridge.toggleReadUnreadActiveChat();
          emitOverlay({
            type: 'toast',
            title: res.unread ? 'Marcada como não lida' : 'Marcada como lida',
            tone: 'success'
          });
        } catch (err) {
          emitOverlay({
            type: 'toast',
            title: 'Erro ao alterar status de leitura',
            message: err instanceof Error ? err.message : String(err),
            tone: 'error'
          });
        }
      })
    );
  }

  if (b.addTaskButton) {
    group.appendChild(
      makeIconBtn(ICONS.checkSquare, 'Adicionar tarefa para esta conversa', '', () => {
        emitOverlay({ type: 'open_tasks' });
      })
    );
  }

  if (b.saveContactButton) {
    group.appendChild(
      makeIconBtn(ICONS.userPlus, 'Salvar Contato (vCard .vcf)', '', () => {
        emitOverlay({ type: 'open_save_contact' });
      })
    );
  }

  if (b.chatInfoButton) {
    group.appendChild(
      makeIconBtn(ICONS.info, 'Informações da Conversa', '', () => {
        emitOverlay({ type: 'open_chat_info' });
      })
    );
  }

  header.appendChild(group);
}

function findComposerPillRow(footer: HTMLElement, composer: HTMLElement): HTMLElement {
  const rightActionEl = footer.querySelector(
    [
      '[data-icon="mic-outlined"]',
      '[data-icon="ptt"]',
      '[data-icon="mic"]',
      '[data-icon="wds-ic-send-filled"]',
      '[data-icon="send"]',
      'button[aria-label*="voz" i]',
      'button[aria-label*="voice" i]',
      'button[aria-label*="Enviar" i]',
      'button[aria-label*="Send" i]'
    ].join(', ')
  ) as HTMLElement | null;

  // Lowest common ancestor (LCA) inside footer between composer and right action button
  if (rightActionEl) {
    const ancestors = new Set<HTMLElement>();
    let cur: HTMLElement | null = composer;
    while (cur && cur !== footer) {
      ancestors.add(cur);
      cur = cur.parentElement;
    }
    cur = rightActionEl;
    while (cur && cur !== footer) {
      if (ancestors.has(cur)) {
        const display = window.getComputedStyle(cur).display;
        const dir = window.getComputedStyle(cur).flexDirection;
        if (display.includes('flex') && !dir.startsWith('column')) {
          return cur;
        }
        return cur;
      }
      cur = cur.parentElement;
    }
  }

  // Fallback: first horizontal flex ancestor wider than composer
  const composerWidth = composer.getBoundingClientRect().width;
  let cur: HTMLElement | null = composer.parentElement;
  while (cur && cur !== footer) {
    const style = window.getComputedStyle(cur);
    if (
      style.display.includes('flex') &&
      !style.flexDirection.startsWith('column') &&
      cur.getBoundingClientRect().width > composerWidth + 24
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }

  return footer;
}

function injectFooterButtons(): void {
  if (!currentSettings) return;
  const footer = document.querySelector('#main footer') as HTMLElement | null;
  if (!footer) return;
  const b = currentSettings.buttons;
  if (!b.aiAssistantButton && !b.quickRepliesButton && !b.likeButton) {
    document.getElementById('wap-footer-inline')?.remove();
    return;
  }

  const composer = footer.querySelector('div[contenteditable="true"]') as HTMLElement | null;
  if (!composer) return;

  const pillRow = findComposerPillRow(footer, composer);
  const existing = document.getElementById('wap-footer-inline');
  if (existing) {
    if (existing.parentElement === pillRow) return;
    existing.remove();
  }

  const group = document.createElement('div');
  group.id = 'wap-footer-inline';
  group.className = 'wap-footer-inline';

  if (b.aiAssistantButton) {
    group.appendChild(
      makeIconBtn(ICONS.sparkles, 'Assistente de IA', '', () => {
        emitOverlay({ type: 'open_ai' });
      })
    );
  }

  if (b.quickRepliesButton) {
    group.appendChild(
      makeIconBtn(ICONS.bolt, 'Respostas Rápidas', '', () => {
        emitOverlay({ type: 'open_quick_replies' });
      })
    );
  }

  if (b.likeButton) {
    group.appendChild(
      makeIconBtn(ICONS.thumbsUp, 'Enviar Curtir (👍)', 'wap-like-btn', async () => {
        try {
          const sent = await waBridge.sendTextToActiveChat('👍');
          if (!sent) {
            throw new Error('Abra uma conversa e tente novamente.');
          }
        } catch (err) {
          emitOverlay({
            type: 'toast',
            title: 'Erro ao enviar 👍',
            message: err instanceof Error ? err.message : String(err),
            tone: 'error'
          });
        }
      })
    );
  }

  pillRow.appendChild(group);
}

function getMsgIdFromNode(msgNode: Element): string {
  const withId = msgNode.closest('[data-id]') ?? msgNode.querySelector('[data-id]');
  return withId?.getAttribute('data-id') || '';
}

function upsertInlineCard(container: Element, className: string, title: string, text: string, keyAttr: string): void {
  const existing = container.querySelector(`[data-wap-card="${keyAttr}"]`);
  if (existing) {
    const body = existing.querySelector('.wap-inline-card-body');
    if (body) body.textContent = text;
    return;
  }
  const card = document.createElement('div');
  card.className = `wap-inline-card ${className}`.trim();
  card.setAttribute('data-wap-card', keyAttr);

  const head = document.createElement('div');
  head.className = 'wap-inline-card-title';
  head.textContent = title;

  const body = document.createElement('div');
  body.className = 'wap-inline-card-body';
  body.textContent = text;

  card.appendChild(head);
  card.appendChild(body);
  container.appendChild(card);
}

function isAudioMessageElement(el: HTMLElement): boolean {
  if (
    el.querySelector(
      [
        'audio',
        '[data-testid="audio-player"]',
        '[data-testid="ptt-player"]',
        '[data-testid="audio-play"]',
        '[data-testid="audio-pause"]',
        '[data-icon*="audio-play" i]',
        '[data-icon*="ptt" i]',
        '[data-icon*="mic" i]',
        'button[aria-label*="mensagem de voz" i]',
        'button[aria-label*="voice message" i]',
        'button[aria-label*="Reproduzir áudio" i]',
        'button[aria-label*="Play audio" i]',
        'button[aria-label*="Pausar" i][aria-label*="voz" i]',
        'button[aria-label*="Pause" i][aria-label*="voice" i]'
      ].join(', ')
    )
  ) {
    return true;
  }

  // Range slider + speed badge (1x / 1,5x / 2x) inside a non-video bubble indicates modern WhatsApp voice player
  if (!el.querySelector('video') && el.querySelector('input[type="range"], [role="slider"]')) {
    const txt = el.textContent || '';
    if (/\b(?:1|1[,.]5|2)x\b/i.test(txt) || el.querySelector('button')) {
      return true;
    }
  }
  return false;
}

function getActiveChatNameDom(): string {
  return (
    document.querySelector('#main header span[dir="auto"], #main header span[title]')?.textContent?.trim() ||
    'Conversa'
  );
}

function snapshotMessageToDomCache(el: HTMLElement, msgId: string, isAudio: boolean, textContent: string): void {
  if (!msgId) return;
  const lower = (el.textContent || '').toLowerCase();
  if (
    lower.includes('mensagem apagada') ||
    lower.includes('this message was deleted') ||
    el.querySelector('[data-icon="recalled"]')
  ) {
    return;
  }

  let type: DeletedMessageType = 'text';
  let mediaUrl: string | undefined;
  const img = el.querySelector('img[src^="blob:"]') as HTMLImageElement | null;
  const video = el.querySelector('video[src^="blob:"]') as HTMLVideoElement | null;
  const audio = el.querySelector('audio[src^="blob:"]') as HTMLAudioElement | null;

  if (isAudio) {
    type = 'ptt';
    mediaUrl = audio?.src;
  } else if (video) {
    type = 'video';
    mediaUrl = video.src;
  } else if (img && img.naturalWidth >= 100) {
    type = 'image';
    mediaUrl = img.src;
  } else if (!textContent) {
    return;
  }

  if (domMsgSnapshotCache.size >= MAX_DOM_CACHE) {
    const oldest = domMsgSnapshotCache.keys().next().value;
    if (oldest) domMsgSnapshotCache.delete(oldest);
  }
  const chatName = getActiveChatNameDom();
  const chatId = msgId.includes('_') ? msgId.split('_')[1] || chatName : chatName;
  domMsgSnapshotCache.set(msgId, {
    id: msgId,
    chatId,
    chatName,
    senderName: el.closest('.message-out') ? 'Você' : chatName,
    type,
    body: textContent,
    mediaUrl,
    timestamp: Date.now()
  });
}

function injectMessageButtons(): void {
  if (!currentSettings) return;
  const b = currentSettings.buttons;
  const main = document.querySelector('#main');
  if (!main) return;

  const rawContainers = Array.from(
    main.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')
  ) as HTMLElement[];

  // Process only innermost container per message to avoid duplicate action bars
  const msgContainers = rawContainers.filter((node) => {
    if (node.matches('.message-in, .message-out') && node.querySelector('[data-testid="msg-container"]')) {
      return false;
    }
    return true;
  });

  for (const el of msgContainers) {
    const isAudio = isAudioMessageElement(el);
    const copyable = el.querySelector('.copyable-text') as HTMLElement | null;
    const textContent = (copyable?.innerText || copyable?.textContent || '').trim();
    const isText = !isAudio && textContent.length >= 2;
    const msgId = getMsgIdFromNode(el);

    if (currentSettings.privacy.recoverDeletedMessages && msgId) {
      snapshotMessageToDomCache(el, msgId, isAudio, textContent);
    }

    if (el.dataset.wapMsgProcessed === '1') continue;

    // Wait for async hydration if neither audio nor text is present yet
    if (!isAudio && !isText) continue;

    // Avoid adding duplicate bars
    if (el.querySelector('.wap-msg-action-bar')) {
      el.dataset.wapMsgProcessed = '1';
      continue;
    }

    el.dataset.wapMsgProcessed = '1';
    const bar = document.createElement('div');
    bar.className = 'wap-msg-action-bar';

    if (isAudio && b.transcribeAudioButton) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wap-msg-chip';
      const defaultLabel = `${ICONS.micText}<span>Transcrever</span>`;
      btn.innerHTML = defaultLabel;
      btn.title = 'Transcrever mensagem de voz em texto';
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        btn.textContent = 'Transcrevendo...';
        try {
          if (msgId) {
            const cached = await getTranscript(msgId).catch(() => undefined);
            if (cached?.text) {
              upsertInlineCard(el, '', 'Transcrição (cache)', cached.text, 'transcript');
              return;
            }
          }

          let base64Data = '';
          let mimeType = 'audio/ogg';
          try {
            const media = await waBridge.downloadMediaForMsg(msgId || '');
            base64Data = media.base64Data;
            mimeType = media.mimeType;
          } catch {
            // Fallback to <audio> element blob URL below
          }

          if (!base64Data) {
            const audioEl =
              (el.querySelector('audio[src^="blob:"]') as HTMLAudioElement | null) ??
              (document.querySelector('audio[src^="blob:"]') as HTMLAudioElement | null);
            if (audioEl?.src?.startsWith('blob:')) {
              const resp = await fetch(audioEl.src);
              const blob = await resp.blob();
              mimeType = blob.type || 'audio/ogg';
              const ab = await blob.arrayBuffer();
              const bytes = new Uint8Array(ab);
              let bin = '';
              for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
              base64Data = btoa(bin);
            }
          }

          if (!base64Data) {
            throw new Error(
              'Clique em Play no áudio uma vez para carregá-lo e clique em Transcrever novamente.'
            );
          }

          const res = await sendBgMessage<{ text: string; provider: string }>({
            type: 'TRANSCRIBE_AUDIO',
            base64Data,
            mimeType
          });

          if (msgId) {
            await saveTranscript({
              msgId,
              text: res.text,
              provider: res.provider,
              createdAt: Date.now()
            }).catch(() => {});
          }
          upsertInlineCard(el, '', `Transcrição (${res.provider})`, res.text, 'transcript');
        } catch (err) {
          emitOverlay({
            type: 'toast',
            title: 'Erro ao transcrever',
            message: err instanceof Error ? err.message : String(err),
            tone: 'error'
          });
        } finally {
          btn.disabled = false;
          btn.innerHTML = defaultLabel;
        }
      });
      bar.appendChild(btn);
    }

    if (bar.children.length > 0) {
      el.appendChild(bar);
    }
  }
}

function extractBubbleText(bubble: HTMLElement): string {
  const lower = (bubble.textContent || '').toLowerCase();
  if (
    lower.includes('mensagem apagada') ||
    lower.includes('esta mensagem foi apagada') ||
    lower.includes('this message was deleted') ||
    bubble.querySelector('[data-icon="recalled"]')
  ) {
    return '';
  }
  const el =
    (bubble.querySelector('span.selectable-text, [data-testid="selectable-text"]') as HTMLElement | null) ??
    (bubble.querySelector('.copyable-text span[dir="ltr"], .copyable-text span[dir="auto"]') as HTMLElement | null) ??
    (bubble.querySelector('.copyable-text') as HTMLElement | null);
  return (el?.innerText || el?.textContent || '').trim();
}

function captureContextTarget(target: EventTarget | null, scheduleCheck = true): void {
  const node = target as HTMLElement | null;
  if (!node || !node.closest('#main')) return;

  // Never walk the whole DOM with TreeWalker on every mousemove/mouseover
  if (!scheduleCheck && document.getElementById('wap-ctx-translate-item')) return;

  const bubble = node.closest(
    '[data-id], [role="row"], .message-in, .message-out, [data-testid="msg-container"]'
  ) as HTMLElement | null;
  if (!bubble) return;

  if (!scheduleCheck && bubble === lastHoveredBubble) return;
  if (!scheduleCheck) lastHoveredBubble = bubble;

  const text = extractBubbleText(bubble);
  if (text.length < 2) {
    if (scheduleCheck) {
      lastContextMsgEl = null;
      lastContextMsgText = '';
    }
    return;
  }
  lastContextMsgEl = (bubble.querySelector('[data-testid="msg-container"]') as HTMLElement | null) ?? bubble;
  lastContextMsgText = text;
  lastContextMsgAt = Date.now();

  if (scheduleCheck) {
    window.setTimeout(injectMessageContextMenuTranslate, 16);
    window.setTimeout(injectMessageContextMenuTranslate, 60);
    window.setTimeout(injectMessageContextMenuTranslate, 180);
  }
}

function bindContextMenuListeners(): void {
  if (contextListenersBound) return;
  contextListenersBound = true;
  document.addEventListener('contextmenu', (e) => captureContextTarget(e.target, true), true);
  document.addEventListener(
    'pointerdown',
    (e) => {
      const node = e.target as HTMLElement | null;
      if (node?.closest('#wap-ctx-translate-item')) return;
      captureContextTarget(e.target, true);
    },
    true
  );
  document.addEventListener('mouseover', (e) => captureContextTarget(e.target, false), true);
}

function closeActiveContextMenu(): void {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
  );
  document.body.click();
}

function findNearestBubbleToMenu(menuList: HTMLElement): { el: HTMLElement; text: string } | null {
  const main = document.querySelector('#main');
  if (!main) return null;
  const mRect = menuList.getBoundingClientRect();
  const mx = mRect.left + mRect.width / 2;
  const my = mRect.top + mRect.height / 2;

  const bubbles = Array.from(
    main.querySelectorAll('[data-testid="msg-container"], .message-in, .message-out')
  ) as HTMLElement[];

  let best: { el: HTMLElement; text: string; dist: number } | null = null;
  for (const b of bubbles) {
    const text = extractBubbleText(b);
    if (text.length < 2) continue;
    const r = b.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const bx = r.left + r.width / 2;
    const by = r.top + r.height / 2;
    const dist = Math.hypot(bx - mx, by - my);
    if (!best || dist < best.dist) {
      best = { el: b, text, dist };
    }
  }
  return best ? { el: best.el, text: best.text } : null;
}

function injectMessageContextMenuTranslate(): void {
  if (!currentSettings?.buttons.translateMessageButton) return;
  if (document.getElementById('wap-ctx-translate-item')) return;

  const found = findOpenMessageMenu();
  if (!found) return;

  const { menuList, refItem } = found;

  let targetEl = lastContextMsgEl;
  let targetText = lastContextMsgText;
  if (!targetEl || !targetEl.isConnected || !targetText || Date.now() - lastContextMsgAt > 20_000) {
    const nearest = findNearestBubbleToMenu(menuList);
    if (!nearest) return;
    targetEl = nearest.el;
    targetText = nearest.text;
  }

  const tagName = menuList.tagName === 'UL' ? 'li' : 'div';
  const item = document.createElement(tagName);
  item.id = 'wap-ctx-translate-item';
  item.className = 'wap-ctx-menu-item';
  item.setAttribute('role', 'menuitem');
  item.setAttribute('tabindex', '0');
  item.innerHTML = `${ICONS.globe}<span>Traduzir mensagem</span>`;

  // Measure native icon and label offsets inside refItem for pixel-perfect alignment
  const menuRect = menuList.getBoundingClientRect();
  const menuPadLeft = Number.parseFloat(window.getComputedStyle(menuList).paddingLeft) || 0;
  const refSvg = refItem.querySelector('svg') as SVGElement | null;
  const refLabel = Array.from(refItem.querySelectorAll('span, div')).find(
    (el) => el.children.length === 0 && (el.textContent || '').trim().length > 0 && !el.closest('svg')
  ) as HTMLElement | undefined;

  const refStyle = window.getComputedStyle(refLabel ?? refItem);
  item.style.color = refStyle.color;
  item.style.fontSize = refStyle.fontSize;
  item.style.fontWeight = refStyle.fontWeight;
  item.style.paddingRight = '12px';

  const refHeight = refItem.getBoundingClientRect().height;
  if (refHeight >= 28 && refHeight <= 56) {
    item.style.height = `${Math.round(refHeight)}px`;
  }

  if (refSvg) {
    const svgRect = refSvg.getBoundingClientRect();
    if (svgRect.width > 0) {
      const iconOffset = Math.max(0, Math.round(svgRect.left - menuRect.left - menuPadLeft));
      item.style.paddingLeft = `${iconOffset}px`;

      const mySvg = item.querySelector('svg') as SVGElement | null;
      if (mySvg) {
        const size = Math.min(22, Math.max(16, Math.round(svgRect.width)));
        mySvg.style.width = `${size}px`;
        mySvg.style.height = `${size}px`;
        mySvg.style.opacity = '1';
      }

      if (refLabel) {
        const labelRect = refLabel.getBoundingClientRect();
        const gap = Math.max(8, Math.round(labelRect.left - svgRect.right));
        item.style.gap = `${gap}px`;
      }
    }
  } else if (refStyle.paddingLeft && refStyle.paddingLeft !== '0px') {
    item.style.paddingLeft = refStyle.paddingLeft;
  }

  const triggerTranslate = async (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    closeActiveContextMenu();

    upsertInlineCard(targetEl!, '', 'Tradução', 'Traduzindo...', 'translation');
    try {
      const res = await sendBgMessage<{ text: string; engine: string }>({
        type: 'TRANSLATE_TEXT',
        text: targetText
      });
      upsertInlineCard(targetEl!, '', 'Tradução', res.text, 'translation');
    } catch (err) {
      targetEl!.querySelector('[data-wap-card="translation"]')?.remove();
      emitOverlay({
        type: 'toast',
        title: 'Erro ao traduzir',
        message: err instanceof Error ? err.message : String(err),
        tone: 'error'
      });
    }
  };

  item.addEventListener('click', triggerTranslate);
  item.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') triggerTranslate(e);
  });

  menuList.appendChild(item);
  ensureMenuNotClipped(menuList);
}

const RECOVERED_TYPE_LABELS: Record<DeletedMessageType, string> = {
  text: 'Texto',
  ptt: 'Voz',
  audio: 'Áudio',
  image: 'Imagem',
  video: 'Vídeo',
  other: 'Mídia'
};

export function triggerRevokedDecoration(msgId?: string): void {
  const main = document.querySelector('#main');
  if (main) {
    const shortTarget = msgId ? extractMsgShortId(msgId) : '';
    const nodes = main.querySelectorAll('[data-id]');
    for (const node of nodes) {
      const el = node as HTMLElement;
      const id = el.getAttribute('data-id') || '';
      if (!msgId || id === msgId || (shortTarget && extractMsgShortId(id) === shortTarget)) {
        delete el.dataset.wapRevokedChecked;
      }
    }
  }
  decorateRevokedMessages().catch(() => {});
}

async function decorateRevokedMessages(): Promise<void> {
  if (!currentSettings?.privacy.recoverDeletedMessages) return;
  const main = document.querySelector('#main');
  if (!main) return;

  const revokedNodes = main.querySelectorAll('[data-id]');
  for (const node of revokedNodes) {
    const el = node as HTMLElement;
    if (el.dataset.wapRevokedChecked === '1') continue;
    const text = (el.textContent || '').toLowerCase();
    const isRevoked =
      text.includes('mensagem apagada') ||
      text.includes('esta mensagem foi apagada') ||
      text.includes('this message was deleted') ||
      Boolean(el.querySelector('[data-icon="recalled"]'));
    if (!isRevoked) continue;

    el.dataset.wapRevokedChecked = '1';
    const msgId = el.getAttribute('data-id') || '';
    if (!msgId) continue;

    let record = await findDeletedMessageByAnyId(msgId).catch(() => undefined);

    // Layer 2 DOM recovery fallback if Store didn't catch the revoke
    if (!record) {
      const shortTarget = extractMsgShortId(msgId);
      let domSnap = domMsgSnapshotCache.get(msgId);
      if (!domSnap && shortTarget) {
        for (const [k, v] of domMsgSnapshotCache) {
          if (extractMsgShortId(k) === shortTarget) {
            domSnap = v;
            break;
          }
        }
      }
      if (domSnap) {
        let media: { blob: Blob; mimetype: string; filename: string } | undefined;
        if (domSnap.mediaUrl?.startsWith('blob:')) {
          try {
            const resp = await fetch(domSnap.mediaUrl);
            const blob = await resp.blob();
            media = {
              blob,
              mimetype: blob.type || 'application/octet-stream',
              filename: `recuperada-${domSnap.type}-${Date.now()}`
            };
          } catch {
            // Blob URL already revoked by WhatsApp — retrieve live blob from URL.createObjectURL hook cache
            const tracked = await waBridge.getTrackedBlobByUrl(domSnap.mediaUrl).catch(() => null);
            if (tracked?.base64Data) {
              const blob = base64ToBlob(tracked.base64Data, tracked.mimeType);
              media = {
                blob,
                mimetype: tracked.mimeType,
                filename: `recuperada-${domSnap.type}-${Date.now()}`
              };
            }
          }
        }
        record = {
          id: domSnap.id,
          chatId: domSnap.chatId,
          chatName: domSnap.chatName,
          senderId: domSnap.senderName,
          senderName: domSnap.senderName,
          type: domSnap.type,
          body: domSnap.body,
          mimetype: media?.mimetype,
          filename: media?.filename,
          hasMediaBlob: Boolean(media),
          originalTimestamp: domSnap.timestamp,
          deletedAt: Date.now()
        };
        await saveDeletedMessage(record, media).catch(() => {});
        updateVaultBadge().catch(() => {});
        const preview = sanitizeDeletedRecordDisplay(record).text;
        emitOverlay({
          type: 'toast',
          title: 'Mensagem apagada recuperada',
          message: `${record.chatName}: ${preview || `[${RECOVERED_TYPE_LABELS[record.type]}]`}`,
          tone: 'info'
        });
      }
    }

    if (!record) continue;

    const { text: cleanText, previewDataUrl } = sanitizeDeletedRecordDisplay(record);
    const target = el.querySelector('[data-testid="msg-container"]') ?? el;
    const isAudio = record.type === 'audio' || record.type === 'ptt';
    const isVideo = record.type === 'video';
    const isImage = record.type === 'image';

    const fallbackSummary = isVideo
      ? 'Vídeo apagado pelo remetente'
      : isAudio
        ? 'Áudio apagado pelo remetente'
        : isImage
          ? 'Imagem apagada pelo remetente'
          : '[Conteúdo apagado]';

    upsertInlineCard(
      target,
      'wap-inline-card-recovered',
      `⚠ MENSAGEM APAGADA (RECUPERADA • ${RECOVERED_TYPE_LABELS[record.type]})`,
      cleanText || fallbackSummary,
      'recovered'
    );

    const card = target.querySelector('[data-wap-card="recovered"]') as HTMLElement | null;
    if (!card || card.querySelector('.wap-recovered-controls')) continue;

    const mediaRec = record.hasMediaBlob
      ? await getDeletedMediaBlob(record.id).catch(() => undefined)
      : undefined;
    const blobMime = (mediaRec?.blob?.type || mediaRec?.mimetype || record.mimetype || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const blobUrl = mediaRec?.blob ? URL.createObjectURL(mediaRec.blob) : '';
    const hasRealVideo = Boolean(isVideo && blobUrl && !blobMime.startsWith('image/'));
    const videoPreviewFallback =
      isVideo && !hasRealVideo
        ? (blobMime.startsWith('image/') && blobUrl ? blobUrl : previewDataUrl)
        : previewDataUrl;
    const downloadUrl = hasRealVideo
      ? blobUrl
      : isVideo
        ? videoPreviewFallback || ''
        : blobUrl || previewDataUrl || '';

    const markInlineViewed = () => {
      markDeletedMessagesViewed([record!.id])
        .then(() => updateVaultBadge())
        .catch(() => {});
    };

    if (isAudio || isVideo || isImage) {
      const controls = document.createElement('div');
      controls.className = 'wap-recovered-controls wap-msg-action-bar';
      controls.style.marginTop = '6px';
      controls.style.flexWrap = 'wrap';

      const mediaMount = document.createElement('div');
      mediaMount.className = 'wap-recovered-media';
      mediaMount.style.marginTop = '6px';
      mediaMount.style.display = 'none';

      let showing = false;
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'wap-msg-chip';

      if (isAudio && blobUrl) {
        toggleBtn.textContent = '▶ Reproduzir áudio';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showing = !showing;
          mediaMount.style.display = showing ? 'block' : 'none';
          toggleBtn.textContent = showing ? 'Ocultar áudio' : '▶ Reproduzir áudio';
          if (showing) {
            markInlineViewed();
            if (!mediaMount.hasChildNodes()) {
              const audio = document.createElement('audio');
              audio.src = blobUrl;
              audio.controls = true;
              audio.autoplay = true;
              audio.style.maxWidth = '280px';
              mediaMount.appendChild(audio);
            }
          }
        });
        controls.appendChild(toggleBtn);
      } else if (hasRealVideo && blobUrl) {
        toggleBtn.textContent = '▶ Reproduzir vídeo';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showing = !showing;
          mediaMount.style.display = showing ? 'block' : 'none';
          toggleBtn.textContent = showing ? 'Ocultar vídeo' : '▶ Reproduzir vídeo';
          if (showing) {
            markInlineViewed();
            if (!mediaMount.hasChildNodes()) {
              const video = document.createElement('video');
              video.src = blobUrl;
              if (previewDataUrl) video.poster = previewDataUrl;
              video.controls = true;
              video.autoplay = true;
              video.playsInline = true;
              video.style.maxWidth = '280px';
              video.style.borderRadius = '6px';
              mediaMount.appendChild(video);
            }
          }
        });
        controls.appendChild(toggleBtn);
      } else if (isVideo && videoPreviewFallback) {
        toggleBtn.textContent = '🖼 Mostrar prévia';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showing = !showing;
          mediaMount.style.display = showing ? 'block' : 'none';
          toggleBtn.textContent = showing ? 'Ocultar prévia' : '🖼 Mostrar prévia';
          if (showing) {
            markInlineViewed();
            if (!mediaMount.hasChildNodes()) {
              const img = document.createElement('img');
              img.src = videoPreviewFallback;
              img.alt = 'Prévia do vídeo apagado';
              img.style.maxWidth = '160px';
              img.style.borderRadius = '6px';
              mediaMount.appendChild(img);
            }
          }
        });
        controls.appendChild(toggleBtn);
      } else if (isImage && (blobUrl || previewDataUrl)) {
        toggleBtn.textContent = '🖼 Mostrar imagem';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showing = !showing;
          mediaMount.style.display = showing ? 'block' : 'none';
          toggleBtn.textContent = showing ? 'Ocultar imagem' : '🖼 Mostrar imagem';
          if (showing) {
            markInlineViewed();
            if (!mediaMount.hasChildNodes()) {
              const img = document.createElement('img');
              img.src = blobUrl || previewDataUrl || '';
              img.alt = 'Imagem apagada recuperada';
              img.style.maxWidth = blobUrl ? '320px' : '160px';
              img.style.maxHeight = blobUrl ? '380px' : '160px';
              img.style.objectFit = 'contain';
              img.style.borderRadius = '6px';
              if (blobUrl) {
                const link = document.createElement('a');
                link.href = blobUrl;
                link.target = '_blank';
                link.rel = 'noreferrer';
                link.appendChild(img);
                mediaMount.appendChild(link);
              } else {
                mediaMount.appendChild(img);
              }
            }
          }
        });
        controls.appendChild(toggleBtn);
      }

      if (downloadUrl) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'wap-msg-chip';
        dlBtn.textContent = hasRealVideo ? '⬇ Baixar vídeo' : '⬇ Baixar';
        dlBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          markInlineViewed();
          const dlExt = hasRealVideo
            ? (blobMime.includes('webm') ? 'webm' : 'mp4')
            : isVideo
              ? 'jpg'
              : isImage
                ? (blobMime.includes('png') ? 'png' : 'jpg')
                : 'ogg';
          const base = record!.filename
            ? record!.filename.replace(/\.[^.]+$/, '')
            : `recuperada-${record!.type}-${record!.id.slice(-8)}`;
          const a = document.createElement('a');
          a.href = downloadUrl;
          a.download = `${base}.${dlExt}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        });
        controls.appendChild(dlBtn);
      }

      if (controls.children.length > 0) {
        card.appendChild(controls);
        card.appendChild(mediaMount);
      }

      if ((isVideo || isImage) && !blobUrl && previewDataUrl) {
        const hint = document.createElement('div');
        hint.style.fontSize = '10.5px';
        hint.style.opacity = '0.75';
        hint.style.marginTop = '4px';
        hint.textContent = isVideo
          ? 'Apenas prévia de baixa resolução (vídeo não foi baixado antes de apagar).'
          : 'Apenas miniatura de baixa resolução (imagem original não foi baixada antes de apagar).';
        card.appendChild(hint);
      }
    }
  }
}

function injectStatusDownloadButton(): void {
  const existing = document.getElementById('wap-status-download-btn');
  if (!currentSettings?.buttons.downloadStatusButton) {
    existing?.remove();
    return;
  }

  // Detect active Status viewer overlay (avoid costly :has(video) queries during video calls)
  const statusViewer = document.querySelector(
    '[data-testid="status-v3-player"], [data-testid="media-viewer"]'
  );
  const inStatus = Boolean(
    statusViewer ||
      (document.querySelector('[data-icon="x-viewer"]') &&
        document.querySelector('[data-testid="status-progress-bar"], [data-icon="status-reply"]'))
  );

  if (!inStatus) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const btn = document.createElement('button');
  btn.id = 'wap-status-download-btn';
  btn.type = 'button';
  btn.className = 'wap-status-dl-btn';
  btn.textContent = '⬇ Baixar Status';
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    btn.disabled = true;
    btn.textContent = '⏳ Baixando...';
    try {
      const media = await waBridge.getCurrentStatusMedia();
      const blob = base64ToBlob(media.base64Data, media.mimeType);
      downloadBlob(blob, media.filename);
      emitOverlay({ type: 'toast', title: 'Status baixado!', message: media.filename, tone: 'success' });
    } catch (err) {
      emitOverlay({
        type: 'toast',
        title: 'Erro ao baixar Status',
        message: err instanceof Error ? err.message : String(err),
        tone: 'error'
      });
    } finally {
      btn.disabled = false;
      btn.textContent = '⬇ Baixar Status';
    }
  });
  document.body.appendChild(btn);
}

function runInjections(): void {
  if (!currentSettings) return;
  syncWaTheme();
  injectSideHeaderButtons();
  injectChatHeaderButtons();
  injectFooterButtons();
  injectMessageButtons();
  injectMessageContextMenuTranslate();
  injectStatusDownloadButton();
  decorateRevokedMessages().catch(() => {});
}

export function refreshDomEnhancements(settings: ExtensionSettings): void {
  currentSettings = settings;
  // Reset injected toolbars so toggled buttons appear/disappear cleanly
  document.getElementById('wap-side-toolbar')?.remove();
  document.getElementById('wap-header-toolbar')?.remove();
  document.getElementById('wap-footer-inline')?.remove();
  document.getElementById('wap-footer-toolbar')?.remove();
  document.getElementById('wap-like-button')?.remove();
  document.getElementById('wap-ctx-translate-item')?.remove();
  applyWallpaper(settings).catch(() => {});
  runInjections();
}

export function startDomEnhancements(settings: ExtensionSettings): void {
  currentSettings = settings;
  bindSettingsButtonDelegate();
  bindSendAndScrollListeners();
  bindContextMenuListeners();
  applyWallpaper(settings).catch(() => {});
  runInjections();

  if (domObserver) domObserver.disconnect();
  domObserver = new MutationObserver((mutations) => {
    if (
      currentSettings?.buttons.translateMessageButton &&
      lastContextMsgAt > 0 &&
      Date.now() - lastContextMsgAt < 5000 &&
      mutations.some((m) => m.addedNodes.length > 0)
    ) {
      if (ctxMenuTimer === null) {
        ctxMenuTimer = window.setTimeout(() => {
          ctxMenuTimer = null;
          injectMessageContextMenuTranslate();
        }, 35);
      }
    }
    if (injectTimer !== null) return;
    injectTimer = window.setTimeout(() => {
      injectTimer = null;
      runInjections();
    }, 500);
  });
  domObserver.observe(document.body, { childList: true, subtree: true });
}
