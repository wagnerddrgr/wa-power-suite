import {
  createBrowserNotification,
  getBrowserTarget,
  getExtApi,
  getManifestVersion
} from '@shared/extApi';
import { getSettings, getUpdateState, saveUpdateState } from '@shared/storage';
import {
  parseCustomUpdateJson,
  parseGitHubRelease,
  type CustomUpdateJsonPayload,
  type GitHubReleasePayload
} from '@shared/updater';
import type { UpdateState } from '@shared/types';

export const UPDATE_ALARM_NAME = 'wap-update-check';

export async function scheduleUpdateAlarm(): Promise<void> {
  const ext = getExtApi();
  if (!ext?.alarms) return;
  const settings = await getSettings();
  await ext.alarms.clear(UPDATE_ALARM_NAME);
  if (!settings.update.enabled) return;
  const hours = Math.max(1, Number(settings.update.checkIntervalHours) || 12);
  ext.alarms.create(UPDATE_ALARM_NAME, {
    delayInMinutes: 5,
    periodInMinutes: hours * 60
  });
}

export async function checkForUpdates(manual = false): Promise<UpdateState> {
  const ext = getExtApi();
  const settings = await getSettings();
  const currentVersion = getManifestVersion();
  const prevState = await getUpdateState();
  const cfg = settings.update;
  const target = getBrowserTarget();

  let result: UpdateState = {
    checkedAt: Date.now(),
    currentVersion,
    latestVersion: currentVersion,
    updateAvailable: false,
    lastNotifiedVersion: prevState?.lastNotifiedVersion
  };

  try {
    if (cfg.sourceType === 'github') {
      const repo = cfg.githubRepo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
      if (!repo || !repo.includes('/')) {
        if (manual) {
          result.error = 'Informe um repositório GitHub válido (ex: usuario/repositorio).';
        }
        await saveUpdateState(result);
        return result;
      }
      const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error(
            'Nenhuma release publicada encontrada neste repositório (GitHub API 404). Verifique "usuario/repositorio" ou publique uma release.'
          );
        }
        throw new Error(`GitHub API retornou ${res.status}.`);
      }
      const payload = (await res.json()) as GitHubReleasePayload;
      result = {
        ...parseGitHubRelease(payload, currentVersion, target),
        lastNotifiedVersion: prevState?.lastNotifiedVersion
      };
    } else {
      const url = cfg.customJsonUrl.trim();
      if (!url) {
        if (manual) {
          result.error = 'Informe a URL do arquivo update.json.';
        }
        await saveUpdateState(result);
        return result;
      }
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Servidor de update retornou ${res.status}.`);
      }
      const payload = (await res.json()) as CustomUpdateJsonPayload;
      result = {
        ...parseCustomUpdateJson(payload, currentVersion, target),
        lastNotifiedVersion: prevState?.lastNotifiedVersion
      };
    }
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
  }

  if (result.updateAvailable) {
    await ext?.action?.setBadgeText?.({ text: 'NEW' });
    await ext?.action?.setBadgeBackgroundColor?.({ color: '#00a884' });

    if (result.lastNotifiedVersion !== result.latestVersion) {
      result.lastNotifiedVersion = result.latestVersion;
      await createBrowserNotification(`wap-update-${result.latestVersion}`, {
        title: `WA Power Suite v${result.latestVersion} disponível!`,
        message: `Você está na v${currentVersion}. Abra a aba Atualizações para baixar o pacote.`
      });
    }
  } else if (!result.error) {
    await ext?.action?.setBadgeText?.({ text: '' });
  }

  await saveUpdateState(result);
  return result;
}
