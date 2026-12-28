import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addAsyncMessageListener,
  createBrowserNotification,
  isFirefoxBrowser,
  openSidebarFromBackground
} from '@shared/extApi';

/* eslint-disable @typescript-eslint/no-explicit-any */
const g = globalThis as any;
const origBrowser = g.browser;
const origChrome = g.chrome;

afterEach(() => {
  if (origBrowser === undefined) delete g.browser;
  else g.browser = origBrowser;
  if (origChrome === undefined) delete g.chrome;
  else g.chrome = origChrome;
  vi.restoreAllMocks();
});

describe('extApi cross-browser adapter', () => {
  it('detects Firefox via browser.sidebarAction', () => {
    delete g.browser;
    g.chrome = { sidePanel: { open: vi.fn() } };
    expect(isFirefoxBrowser()).toBe(false);

    g.browser = { sidebarAction: { open: vi.fn() } };
    expect(isFirefoxBrowser()).toBe(true);
  });

  it('includes silent option on Chrome and omits it on Firefox in notifications.create', async () => {
    const chromeCreate = vi.fn().mockResolvedValue('id-1');
    delete g.browser;
    g.chrome = {
      runtime: { getURL: (p: string) => `chrome-extension://abc/${p}` },
      notifications: { create: chromeCreate }
    };

    await createBrowserNotification('n1', {
      title: 'Teste',
      message: 'Msg',
      silent: true
    });
    expect(chromeCreate).toHaveBeenCalledWith('n1', {
      type: 'basic',
      iconUrl: 'chrome-extension://abc/icons/icon-128.png',
      title: 'Teste',
      message: 'Msg',
      silent: true
    });

    const firefoxCreate = vi.fn().mockResolvedValue('id-2');
    delete g.chrome;
    g.browser = {
      sidebarAction: { open: vi.fn() },
      runtime: { getURL: (p: string) => `moz-extension://xyz/${p}` },
      notifications: { create: firefoxCreate }
    };

    await createBrowserNotification('n2', {
      title: 'Teste FF',
      message: 'Msg FF',
      silent: true
    });
    expect(firefoxCreate).toHaveBeenCalledWith('n2', {
      type: 'basic',
      iconUrl: 'moz-extension://xyz/icons/icon-128.png',
      title: 'Teste FF',
      message: 'Msg FF'
    });
    expect('silent' in firefoxCreate.mock.calls[0][1]).toBe(false);
  });

  it('returns Promise from onMessage listener in Firefox and uses sendResponse + true in Chrome', async () => {
    let ffListener: ((msg: any, sender: any) => any) | undefined;
    delete g.chrome;
    g.browser = {
      sidebarAction: { open: vi.fn() },
      runtime: {
        onMessage: {
          addListener: (fn: any) => {
            ffListener = fn;
          }
        }
      }
    };
    addAsyncMessageListener(async (msg) => ({ ok: true, echo: msg.ping }));
    const ffResult = await ffListener?.({ ping: 'pong' }, {});
    expect(ffResult).toEqual({ ok: true, echo: 'pong' });

    let chromeListener: ((msg: any, sender: any, sendResponse: any) => any) | undefined;
    delete g.browser;
    g.chrome = {
      sidePanel: { open: vi.fn() },
      runtime: {
        onMessage: {
          addListener: (fn: any) => {
            chromeListener = fn;
          }
        }
      }
    };
    addAsyncMessageListener(async (msg) => ({ ok: true, echo: msg.ping }));
    const sendResponse = vi.fn();
    const keepOpen = chromeListener?.({ ping: 'chrome' }, {}, sendResponse);
    expect(keepOpen).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, echo: 'chrome' });
  });

  it('opens sidePanel on Chrome, sidebarAction on Firefox, and applies focus/window/tab fallbacks', async () => {
    const sidePanelOpen = vi.fn().mockResolvedValue(undefined);
    delete g.browser;
    g.chrome = { sidePanel: { open: sidePanelOpen } };
    await openSidebarFromBackground(42);
    expect(sidePanelOpen).toHaveBeenCalledWith({ tabId: 42 });

    // Chrome sidePanel.open fails (e.g., lost user gesture from content script) -> popup window fallback
    const chromeWinCreate = vi.fn().mockResolvedValue({ id: 77 });
    g.chrome = {
      sidePanel: { open: vi.fn().mockRejectedValue(new Error('user gesture required')) },
      runtime: { getURL: (p: string) => `chrome-extension://abc/${p}` },
      tabs: { query: vi.fn().mockResolvedValue([]), update: vi.fn(), create: vi.fn() },
      windows: { create: chromeWinCreate, update: vi.fn() }
    };
    await openSidebarFromBackground(42);
    expect(chromeWinCreate).toHaveBeenCalledWith({
      url: 'chrome-extension://abc/sidepanel.html',
      type: 'popup',
      width: 440,
      height: 680
    });

    // Existing settings tab -> focus window & activate tab without duplicating
    const focusWin = vi.fn().mockResolvedValue(undefined);
    const activateTab = vi.fn().mockResolvedValue(undefined);
    const createWinDup = vi.fn();
    g.chrome = {
      sidePanel: { open: vi.fn().mockRejectedValue(new Error('no gesture')) },
      runtime: { getURL: (p: string) => `chrome-extension://abc/${p}` },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 5, windowId: 12 }]),
        update: activateTab,
        create: vi.fn()
      },
      windows: { create: createWinDup, update: focusWin }
    };
    await openSidebarFromBackground(42);
    expect(focusWin).toHaveBeenCalledWith(12, { focused: true });
    expect(activateTab).toHaveBeenCalledWith(5, { active: true });
    expect(createWinDup).not.toHaveBeenCalled();

    // Firefox sidebarAction succeeds directly
    const sidebarOpenOk = vi.fn().mockResolvedValue(undefined);
    const tabsCreate = vi.fn().mockResolvedValue({ id: 9 });
    delete g.chrome;
    g.browser = {
      sidebarAction: { open: sidebarOpenOk },
      runtime: { getURL: (p: string) => `moz-extension://xyz/${p}` },
      tabs: { query: vi.fn().mockResolvedValue([]), update: vi.fn(), create: tabsCreate }
    };
    await openSidebarFromBackground();
    expect(sidebarOpenOk).toHaveBeenCalledTimes(1);
    expect(tabsCreate).not.toHaveBeenCalled();

    // Firefox sidebarAction rejects without windows.create -> tab fallback
    const sidebarOpenFail = vi.fn().mockRejectedValue(new Error('user input handler required'));
    g.browser.sidebarAction.open = sidebarOpenFail;
    await openSidebarFromBackground();
    expect(sidebarOpenFail).toHaveBeenCalledTimes(1);
    expect(tabsCreate).toHaveBeenCalledWith({ url: 'moz-extension://xyz/sidepanel.html' });

    // Firefox sidebarAction rejects with windows.create -> popup window fallback
    const ffWinCreate = vi.fn().mockResolvedValue({ id: 88 });
    g.browser.windows = { create: ffWinCreate, update: vi.fn() };
    await openSidebarFromBackground();
    expect(ffWinCreate).toHaveBeenCalledWith({
      url: 'moz-extension://xyz/sidepanel.html',
      type: 'popup',
      width: 440,
      height: 680
    });
  });
});
