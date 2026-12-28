import type { PrivacySettings } from '@shared/types';
import { stripUnreadCountFromTitle } from '@shared/titleGuard';
import { discoverModules, jidToString } from './waStore';

/* eslint-disable @typescript-eslint/no-explicit-any */
let stealthState: Partial<PrivacySettings> = {};
let bypassNextReadReceipt = false;
let titleGuardInstalled = false;
let titleObserver: MutationObserver | null = null;
const patchedFns = new WeakSet<Function>();

export function setBypassNextReadReceipt(allow: boolean): void {
  bypassNextReadReceipt = allow;
}

export function getStealthState(): Partial<PrivacySettings> {
  return stealthState;
}

function isStatusJid(target: any): boolean {
  const s = jidToString(target?.id ?? target);
  return s === 'status@broadcast' || s.includes('status@broadcast');
}

function wrapMethod(obj: any, methodName: string, interceptor: (orig: Function, args: any[]) => any): void {
  if (!obj) return;
  const orig = obj[methodName];
  if (typeof orig !== 'function' || patchedFns.has(orig)) return;
  const wrapped = function (this: any, ...args: any[]) {
    return interceptor.call(this, orig, args);
  };
  patchedFns.add(wrapped);
  try {
    obj[methodName] = wrapped;
  } catch {
    // Non-writable property; skip safely
  }
}

export function applyStealthPatches(): void {
  const mods = discoverModules();

  // Hide typing / recording status
  if (mods.ChatState) {
    wrapMethod(mods.ChatState, 'sendChatstateComposing', function (this: any, orig, args) {
      if (stealthState.hideTypingStatus) return Promise.resolve();
      return orig.apply(this, args);
    });
    wrapMethod(mods.ChatState, 'markComposing', function (this: any, orig, args) {
      if (stealthState.hideTypingStatus) return Promise.resolve();
      return orig.apply(this, args);
    });
    wrapMethod(mods.ChatState, 'sendChatstateRecording', function (this: any, orig, args) {
      if (stealthState.hideRecordingStatus) return Promise.resolve();
      return orig.apply(this, args);
    });
    wrapMethod(mods.ChatState, 'markRecording', function (this: any, orig, args) {
      if (stealthState.hideRecordingStatus) return Promise.resolve();
      return orig.apply(this, args);
    });
    wrapMethod(mods.ChatState, 'sendChatState', function (this: any, orig, args) {
      const state = String(args[1] || args[0]?.state || '').toLowerCase();
      if (stealthState.hideTypingStatus && state.includes('composing')) return Promise.resolve();
      if (stealthState.hideRecordingStatus && state.includes('recording')) return Promise.resolve();
      return orig.apply(this, args);
    });
  }

  // Disable read receipts & view status silently
  if (mods.SendSeen) {
    for (const fnName of ['sendSeen', 'markSeen', 'sendReadReceipt']) {
      wrapMethod(mods.SendSeen, fnName, function (this: any, orig, args) {
        if (bypassNextReadReceipt) {
          bypassNextReadReceipt = false;
          return orig.apply(this, args);
        }
        if (stealthState.viewStatusSilently && isStatusJid(args[0])) {
          return Promise.resolve();
        }
        if (stealthState.disableReadReceipts) {
          return Promise.resolve();
        }
        return orig.apply(this, args);
      });
    }
  }

  // View status silently
  if (mods.SendStatusSeen) {
    for (const fnName of ['sendStatusSeen', 'markStatusRead', 'sendReadReceipt']) {
      wrapMethod(mods.SendStatusSeen, fnName, function (this: any, orig, args) {
        if (stealthState.viewStatusSilently) return Promise.resolve();
        return orig.apply(this, args);
      });
    }
  }

  // Play audio privately (block played receipt)
  if (mods.SendPlayed) {
    for (const fnName of ['markPlayed', 'sendPlayed', 'sendPlayedReceipt']) {
      wrapMethod(mods.SendPlayed, fnName, function (this: any, orig, args) {
        if (stealthState.playAudioPrivately) return Promise.resolve();
        return orig.apply(this, args);
      });
    }
  }

  // Hide online status (invisible mode)
  if (mods.PresenceAction) {
    for (const fnName of ['sendPresenceAvailable', 'markAvailable']) {
      wrapMethod(mods.PresenceAction, fnName, function (this: any, orig, args) {
        if (stealthState.hideOnlineStatus) {
          if (typeof mods.PresenceAction.sendPresenceUnavailable === 'function') {
            return mods.PresenceAction.sendPresenceUnavailable();
          }
          return Promise.resolve();
        }
        return orig.apply(this, args);
      });
    }
  }

  // Disable audio/video calls
  if (mods.CallCollection) {
    for (const fnName of ['handleCall', 'offerCall', 'startCall']) {
      wrapMethod(mods.CallCollection, fnName, function (this: any, orig, args) {
        if (stealthState.disableCalls) {
          return Promise.resolve(false);
        }
        return orig.apply(this, args);
      });
    }
  }
}

function installTitleGuard(): void {
  if (titleGuardInstalled) return;
  titleGuardInstalled = true;

  const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  if (desc && desc.get && desc.set && desc.configurable) {
    const origGet = desc.get;
    const origSet = desc.set;
    Object.defineProperty(document, 'title', {
      configurable: true,
      get() {
        const val = origGet.call(document);
        return stealthState.hideTabUnreadCount ? stripUnreadCountFromTitle(val) : val;
      },
      set(val: string) {
        const next = stealthState.hideTabUnreadCount ? stripUnreadCountFromTitle(val) : val;
        origSet.call(document, next);
      }
    });
  }

  const cleanNow = () => {
    if (stealthState.hideTabUnreadCount) {
      const cleaned = stripUnreadCountFromTitle(document.title);
      if (document.title !== cleaned) {
        document.title = cleaned;
      }
    }
  };

  titleObserver = new MutationObserver(cleanNow);
  const observeHead = () => {
    const titleEl = document.querySelector('title');
    if (titleEl && titleObserver) {
      titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
  };
  observeHead();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      observeHead();
      cleanNow();
    });
  }
}

export function updateStealthConfig(next: Partial<PrivacySettings>): void {
  stealthState = { ...stealthState, ...next };
  installTitleGuard();
  if (stealthState.hideTabUnreadCount) {
    document.title = stripUnreadCountFromTitle(document.title);
  }
  applyStealthPatches();
}
