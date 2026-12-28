import { getSettings, onSettingsChanged } from '@shared/storage';
import type { ExtensionSettings } from '@shared/types';

function applyHtmlFlags(settings: ExtensionSettings): void {
  const root = document.documentElement;
  const p = settings.privacy;
  root.dataset.wapBlurNames = String(Boolean(p.blurContactNames));
  root.dataset.wapBlurPhotos = String(Boolean(p.blurContactPhotos));
  root.dataset.wapBlurRecent = String(Boolean(p.blurRecentMessages));
  root.dataset.wapBlurMessages = String(Boolean(p.blurConversationMessages));
  root.dataset.wapBlurComposer = String(Boolean(p.blurMessageComposer));
  root.dataset.wapDisableCalls = String(Boolean(p.disableCalls));

  // Push stealth flags to MAIN world immediately
  window.postMessage(
    {
      source: '__WAP_RPC_REQ__',
      id: `early-${Date.now()}`,
      method: 'updateStealth',
      params: p
    },
    '*'
  );
}

getSettings().then(applyHtmlFlags).catch(() => {});
onSettingsChanged(applyHtmlFlags);
