/* eslint-disable @typescript-eslint/no-explicit-any */

export type ExtBrowserTarget = 'chrome' | 'firefox';

export type ExtStorageChange = {
  newValue?: any;
  oldValue?: any;
};

export type ExtSidebarAction = {
  open: () => Promise<void>;
  close?: () => Promise<void>;
};

export type ExtApi = typeof chrome & {
  sidebarAction?: ExtSidebarAction;
};

export function getExtApi(): ExtApi | undefined {
  const g = globalThis as any;
  return (g.browser ?? g.chrome) as ExtApi | undefined;
}

export function isFirefoxBrowser(): boolean {
  const g = globalThis as any;
  if (Boolean(g.browser?.sidebarAction)) return true;
  return typeof navigator !== 'undefined' && /Firefox\//i.test(navigator.userAgent);
}

export function getBrowserTarget(): ExtBrowserTarget {
  return isFirefoxBrowser() ? 'firefox' : 'chrome';
}

export function hasExtStorage(): boolean {
  return Boolean(getExtApi()?.storage?.local);
}

export function getManifestVersion(): string {
  return getExtApi()?.runtime?.getManifest?.()?.version || '1.0.0';
}

export function getExtUrl(path: string): string {
  return getExtApi()?.runtime?.getURL?.(path) || path;
}

export async function sendRuntimeMessage<T = any>(msg: unknown): Promise<T> {
  const ext = getExtApi();
  if (!ext?.runtime?.sendMessage) {
    throw new Error('API de mensagens da extensão indisponível.');
  }
  return (await ext.runtime.sendMessage(msg)) as T;
}

export function addAsyncMessageListener(
  handler: (message: any, sender: chrome.runtime.MessageSender) => Promise<unknown>
): void {
  const g = globalThis as any;
  const browserApi = g.browser;
  const usePromiseReturn =
    typeof browserApi?.runtime?.onMessage?.addListener === 'function' &&
    (isFirefoxBrowser() || !g.chrome?.sidePanel);

  if (usePromiseReturn) {
    browserApi.runtime.onMessage.addListener(
      (message: any, sender: chrome.runtime.MessageSender) =>
        handler(message, sender).catch((err) => ({
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        }))
    );
    return;
  }

  const ext = getExtApi();
  if (!ext?.runtime?.onMessage?.addListener) return;
  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handler(message, sender)
      .then((res) => sendResponse(res))
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        });
      });
    return true;
  });
}

export async function createBrowserNotification(
  id: string,
  opts: {
    title: string;
    message: string;
    iconPath?: string;
    silent?: boolean;
  }
): Promise<void> {
  const ext = getExtApi();
  if (!ext?.notifications?.create) return;

  const payload: chrome.notifications.NotificationOptions<true> = {
    type: 'basic',
    iconUrl: getExtUrl(opts.iconPath || 'icons/icon-128.png'),
    title: opts.title,
    message: opts.message
  };

  // Firefox rejects unsupported NotificationOptions properties like "silent".
  if (opts.silent !== undefined && !isFirefoxBrowser()) {
    payload.silent = opts.silent;
  }

  try {
    await ext.notifications.create(id, payload);
  } catch {
    // Ignore notification errors (e.g., OS DND or unsupported option)
  }
}

export async function openSidebarFromUi(): Promise<boolean> {
  const ext = getExtApi();
  if (isFirefoxBrowser() && ext?.sidebarAction?.open) {
    await ext.sidebarAction.open();
    return true;
  }
  await sendRuntimeMessage({ type: 'OPEN_SIDEPANEL' });
  return true;
}

export async function openSidebarFromBackground(tabId?: number): Promise<void> {
  const ext = getExtApi();
  if (!ext) return;

  if (tabId && ext.sidePanel?.open) {
    try {
      await ext.sidePanel.open({ tabId });
      return;
    } catch {
      // Chrome may drop the user gesture token when triggered from a content script; fall through.
    }
  }

  if (ext.sidebarAction?.open) {
    try {
      await ext.sidebarAction.open();
      return;
    } catch {
      // Likely triggered without a direct user gesture (e.g., content script button); fall through.
    }
  }

  const url = getExtUrl('sidepanel.html');

  // Fallback 1: focus existing settings tab/window if already open
  if (ext.tabs?.query) {
    try {
      const existing = await ext.tabs.query({ url });
      if (existing[0]?.id !== undefined) {
        if (existing[0].windowId !== undefined && ext.windows?.update) {
          await ext.windows.update(existing[0].windowId, { focused: true });
        }
        await ext.tabs.update(existing[0].id, { active: true });
        return;
      }
    } catch {
      // Continue to window/tab fallback
    }
  }

  // Fallback 2: open clean standalone popup window (works in both Chrome and Firefox)
  if (ext.windows?.create) {
    try {
      await ext.windows.create({ url, type: 'popup', width: 440, height: 680 });
      return;
    } catch {
      // Continue to tab fallback
    }
  }

  // Fallback 3: open as a regular browser tab
  if (ext.tabs?.create) {
    await ext.tabs.create({ url });
  }
}

export async function hasWhatsAppHostPermission(): Promise<boolean> {
  const ext = getExtApi();
  if (!ext?.permissions?.contains) return true;
  try {
    return Boolean(await ext.permissions.contains({ origins: ['https://web.whatsapp.com/*'] }));
  } catch {
    return true;
  }
}

export async function requestWhatsAppHostPermission(): Promise<boolean> {
  const ext = getExtApi();
  if (!ext?.permissions?.request) return false;
  try {
    return Boolean(
      await ext.permissions.request({
        origins: [
          'https://web.whatsapp.com/*',
          'https://*.whatsapp.net/*',
          'https://*.fbcdn.net/*'
        ]
      })
    );
  } catch {
    return false;
  }
}
