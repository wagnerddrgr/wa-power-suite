import type { UpdateCheckResult } from './types';

function normalizeVersion(v: string): number[] {
  const cleaned = String(v || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  while (parts.length < 3) parts.push(0);
  return parts;
}

/**
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a);
  const pb = normalizeVersion(b);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  prerelease?: boolean;
  draft?: boolean;
  assets?: GitHubReleaseAsset[];
}

export function parseGitHubRelease(
  payload: GitHubReleasePayload | GitHubReleasePayload[],
  currentVersion: string,
  browserTarget: 'chrome' | 'firefox' = 'chrome'
): UpdateCheckResult {
  const now = Date.now();
  const list = Array.isArray(payload) ? payload : [payload];
  const stable = list.find((r) => r && !r.draft && !r.prerelease);

  if (!stable || !stable.tag_name) {
    return {
      checkedAt: now,
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      error: 'Nenhuma release estável encontrada.'
    };
  }

  const latestVersion = stable.tag_name.trim().replace(/^v/i, '');
  const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
  const assets = Array.isArray(stable.assets) ? stable.assets : [];
  const preferred =
    browserTarget === 'firefox'
      ? (assets.find((a) => /firefox/i.test(a.name || '') && a.name?.endsWith('.xpi')) ??
        assets.find((a) => a.name?.endsWith('.xpi')) ??
        assets.find((a) => /firefox/i.test(a.name || '') && a.name?.endsWith('.zip')) ??
        assets.find((a) => a.name?.endsWith('.zip')) ??
        assets[0])
      : (assets.find((a) => a.name?.endsWith('.zip') && !/firefox/i.test(a.name || '')) ??
        assets.find((a) => a.name?.endsWith('.zip')) ??
        assets.find((a) => a.name?.endsWith('.crx')) ??
        assets[0]);

  return {
    checkedAt: now,
    currentVersion,
    latestVersion,
    updateAvailable,
    downloadUrl: preferred?.browser_download_url || stable.html_url,
    releaseUrl: stable.html_url,
    changelog: stable.body || stable.name || ''
  };
}

export interface CustomUpdateJsonPayload {
  version?: string;
  downloadUrl?: string;
  firefoxDownloadUrl?: string;
  releaseUrl?: string;
  changelog?: string;
  sha256?: string;
  firefoxSha256?: string;
  releasedAt?: string;
}

export function parseCustomUpdateJson(
  payload: CustomUpdateJsonPayload,
  currentVersion: string,
  browserTarget: 'chrome' | 'firefox' = 'chrome'
): UpdateCheckResult {
  const now = Date.now();
  if (!payload || typeof payload.version !== 'string' || !payload.version.trim()) {
    return {
      checkedAt: now,
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      error: 'JSON de atualização inválido: campo "version" ausente.'
    };
  }

  const latestVersion = payload.version.trim().replace(/^v/i, '');
  const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
  const downloadUrl =
    browserTarget === 'firefox'
      ? payload.firefoxDownloadUrl || payload.downloadUrl
      : payload.downloadUrl;
  const sha256 =
    browserTarget === 'firefox'
      ? payload.firefoxSha256 || payload.sha256
      : payload.sha256;

  return {
    checkedAt: now,
    currentVersion,
    latestVersion,
    updateAvailable,
    downloadUrl,
    releaseUrl: payload.releaseUrl || downloadUrl,
    changelog: payload.changelog || '',
    sha256
  };
}
