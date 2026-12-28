import type { ActiveChatInfo } from '@shared/types';
import { discoverModules, jidToPhone, jidToString, safeModelsArray } from './waStore';
import {
  blobToBase64,
  extractBlobFromMsg,
  getCachedMediaForMsg,
  getLastCapturedAudio
} from './waMedia';
import { setBypassNextReadReceipt } from './waStealth';

/* eslint-disable @typescript-eslint/no-explicit-any */
function getActiveChat(): any {
  const mods = discoverModules();
  if (typeof mods.ChatCollection?.getActive === 'function') {
    const active = mods.ChatCollection.getActive();
    if (active) return active;
  }
  const chats = safeModelsArray(mods.ChatCollection);
  return chats.find((c) => c.active);
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function getActiveChatInfo(): Promise<ActiveChatInfo | null> {
  const chat = getActiveChat();
  if (!chat) {
    // Fallback from DOM header title
    const headerTitle = document.querySelector('#main header [dir="auto"], #main header span[title]')?.textContent?.trim();
    if (!headerTitle) return null;
    return {
      id: headerTitle,
      name: headerTitle,
      phone: '',
      isGroup: false,
      isMyContact: false,
      isPinned: false,
      unreadCount: 0,
      labels: [],
      recentMessages: []
    };
  }

  const id = jidToString(chat.id);
  const isGroup = Boolean(chat.isGroup ?? id.endsWith('@g.us'));
  const phone = isGroup ? '' : jidToPhone(chat.contact?.phoneNumber ? jidToString(chat.contact.phoneNumber) : id);

  const msgs = safeModelsArray(chat.msgs)
    .filter((m: any) => m.type === 'chat' || m.caption || m.body)
    .slice(-15)
    .map((m: any) => ({
      id: jidToString(m.id),
      fromMe: Boolean(m.id?.fromMe),
      senderName: m.senderObj?.name || m.senderObj?.pushname || m.notifyName || (m.id?.fromMe ? 'Eu' : chat.formattedTitle || 'Contato'),
      body: String(m.body || m.caption || ''),
      timestamp: Number(m.t || 0) * (Number(m.t || 0) < 1e12 ? 1000 : 1)
    }));

  const mods = discoverModules();
  const groupMeta = isGroup ? mods.GroupMetadataCollection?.get?.(chat.id) : null;
  const labels = Array.isArray(chat.labels)
    ? chat.labels.map((lid: any) => mods.LabelCollection?.get?.(lid)?.name || String(lid))
    : [];

  return {
    id,
    name: String(chat.formattedTitle || chat.name || chat.contact?.name || id),
    phone,
    isGroup,
    isMyContact: Boolean(chat.contact?.isMyContact),
    isPinned: Boolean((chat.pin ?? 0) > 0),
    unreadCount: Number(chat.unreadCount ?? 0),
    labels,
    participantCount: groupMeta?.participants?.length ?? groupMeta?.size,
    description: groupMeta?.desc || undefined,
    recentMessages: msgs
  };
}

function findSendButton(): HTMLElement | null {
  const btn = document.querySelector(
    [
      '#main footer button[aria-label*="Enviar" i]',
      '#main footer button[aria-label*="Send" i]',
      '#main footer [data-icon="wds-ic-send-filled"]',
      '#main footer [data-icon="send"]',
      '#main footer [data-icon*="send" i]'
    ].join(', ')
  );
  if (!btn) return null;
  return (btn.closest('button, [role="button"]') as HTMLElement | null) ?? (btn as HTMLElement);
}

export async function sendTextToActiveChat(text: string): Promise<boolean> {
  const mods = discoverModules();
  const chat = getActiveChat();

  if (chat) {
    const sendTextFn =
      typeof mods.SendTextMsg?.sendTextMsgToChat === 'function'
        ? mods.SendTextMsg.sendTextMsgToChat
        : typeof mods.SendTextMsg?.default === 'function'
          ? mods.SendTextMsg.default
          : null;
    if (sendTextFn) {
      try {
        await sendTextFn(chat, text);
        return true;
      } catch {
        // Fallback below
      }
    }

    if (typeof mods.SendMsg?.addAndSendMsgToChat === 'function') {
      try {
        await mods.SendMsg.addAndSendMsgToChat(chat, {
          type: 'chat',
          body: text
        });
        return true;
      } catch {
        // Fallback below
      }
    }
  }

  // DOM fallback compatible with WhatsApp Web Lexical editor
  const composer = document.querySelector(
    '#main footer div[contenteditable="true"]'
  ) as HTMLElement | null;
  if (!composer) return false;

  composer.focus();
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    composer.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      })
    );
  } catch {
    // Will fall back to execCommand below
  }

  await new Promise((r) => setTimeout(r, 40));

  if (!(composer.textContent || '').includes(text)) {
    composer.focus();
    document.execCommand('insertText', false, text);
    composer.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })
    );
  }

  // Poll for Send button up to 500ms while Lexical updates footer state
  for (let elapsed = 0; elapsed <= 500; elapsed += 40) {
    const sendBtn = findSendButton();
    if (sendBtn) {
      sendBtn.click();
      return true;
    }
    await new Promise((r) => setTimeout(r, 40));
  }

  composer.focus();
  composer.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    })
  );
  return true;
}

export async function togglePinActiveChat(): Promise<{ pinned: boolean }> {
  const mods = discoverModules();
  const chat = getActiveChat();
  if (!chat) throw new Error('Nenhuma conversa aberta.');
  const nextPinned = !((chat.pin ?? 0) > 0);
  if (typeof mods.PinChat?.setPin === 'function') {
    await mods.PinChat.setPin(chat, nextPinned);
    return { pinned: nextPinned };
  }
  if (typeof chat.setPin === 'function') {
    await chat.setPin(nextPinned);
    return { pinned: nextPinned };
  }
  throw new Error('Função de fixar conversa indisponível nesta versão do WhatsApp Web.');
}

export async function toggleReadUnreadActiveChat(): Promise<{ unread: boolean }> {
  const mods = discoverModules();
  const chat = getActiveChat();
  if (!chat) throw new Error('Nenhuma conversa aberta.');
  const currentlyUnread = Number(chat.unreadCount ?? 0) !== 0;

  if (currentlyUnread) {
    setBypassNextReadReceipt(true);
    try {
      if (typeof mods.SendSeen?.sendSeen === 'function') {
        await mods.SendSeen.sendSeen(chat);
        return { unread: false };
      }
    } finally {
      setBypassNextReadReceipt(false);
    }
    throw new Error('Não foi possível marcar como lida.');
  } else {
    if (typeof mods.UpdateUnread?.markUnread === 'function') {
      await mods.UpdateUnread.markUnread(chat, true);
      return { unread: true };
    }
    throw new Error('Não foi possível marcar como não lida.');
  }
}

export async function openChatByPhone(phone: string, text?: string): Promise<boolean> {
  const clean = phone.replace(/\D/g, '');
  if (!clean) throw new Error('Número de telefone inválido.');

  const mods = discoverModules();
  const jid = `${clean}@c.us`;
  if (mods.WidFactory?.createWid && mods.Cmd?.openChatBottom && mods.ChatCollection?.find) {
    try {
      const wid = mods.WidFactory.createWid(jid);
      const chat = await mods.ChatCollection.find(wid);
      if (chat) {
        await mods.Cmd.openChatBottom(chat);
        if (text?.trim()) {
          setTimeout(() => {
            const composer = document.querySelector('#main footer div[contenteditable="true"]') as HTMLElement | null;
            if (composer) {
              composer.focus();
              document.execCommand('insertText', false, text.trim());
            }
          }, 350);
        }
        return true;
      }
    } catch {
      // Fallback to internal link navigation
    }
  }

  // Fallback: WhatsApp Web SPA internal send link handler
  const url = `https://api.whatsapp.com/send?phone=${clean}${
    text?.trim() ? `&text=${encodeURIComponent(text.trim())}` : ''
  }`;
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

export async function downloadMediaForMsg(msgId: string): Promise<{
  base64Data: string;
  mimeType: string;
  filename: string;
}> {
  // Fast path: audio already pre-captured silently when it arrived
  if (msgId) {
    const preCaptured = getCachedMediaForMsg(msgId);
    if (preCaptured) {
      return {
        base64Data: await blobToBase64(preCaptured.blob),
        mimeType: preCaptured.mimeType,
        filename: `audio-${Date.now()}.ogg`
      };
    }
  }

  const mods = discoverModules();
  const candidates = [
    ...safeModelsArray(getActiveChat()?.msgs),
    ...safeModelsArray(mods.MsgCollection)
  ];
  const shortTarget = msgId ? msgId.split('_').pop() || msgId : '';
  const msg = msgId
    ? candidates.find((m) => {
        const ser = jidToString(m.id);
        const shortId = typeof m.id?.id === 'string' ? m.id.id : '';
        return (
          ser === msgId ||
          shortId === msgId ||
          (shortTarget && (shortId === shortTarget || ser.endsWith(`_${shortTarget}`)))
        );
      })
    : undefined;

  if (msg) {
    const extracted = await extractBlobFromMsg(msg, { forceDownload: true });
    if (extracted) {
      return {
        base64Data: await blobToBase64(extracted.blob),
        mimeType: extracted.mimeType,
        filename: msg.filename || `audio-${Date.now()}.ogg`
      };
    }
  }

  // Fallback: passively captured audio blob from URL.createObjectURL / HTMLMediaElement.play
  const captured = getLastCapturedAudio();
  if (captured) {
    return {
      base64Data: await blobToBase64(captured.blob),
      mimeType: captured.mimeType,
      filename: `audio-${Date.now()}.ogg`
    };
  }

  throw new Error(
    'Não foi possível capturar o áudio. Clique em Play para tocar o áudio uma vez e clique em Transcrever novamente.'
  );
}

export async function getCurrentStatusMedia(): Promise<{
  base64Data: string;
  mimeType: string;
  filename: string;
}> {
  // Prefer currently visible video/image element in Status viewer
  const video = document.querySelector('video[src^="blob:"], video[src^="https:"]') as HTMLVideoElement | null;
  if (video?.src) {
    const res = await fetch(video.src);
    const blob = await res.blob();
    return {
      base64Data: arrayBufferToBase64(await blob.arrayBuffer()),
      mimeType: blob.type || 'video/mp4',
      filename: `whatsapp-status-${Date.now()}.mp4`
    };
  }

  const imgs = Array.from(document.querySelectorAll('img[src^="blob:"]')) as HTMLImageElement[];
  const bigImg = imgs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (bigImg && bigImg.width > 120 && bigImg.height > 120) {
    const res = await fetch(bigImg.src);
    const blob = await res.blob();
    const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    return {
      base64Data: arrayBufferToBase64(await blob.arrayBuffer()),
      mimeType: blob.type || 'image/jpeg',
      filename: `whatsapp-status-${Date.now()}.${ext}`
    };
  }

  throw new Error('Nenhuma imagem ou vídeo de Status detectado no momento.');
}
