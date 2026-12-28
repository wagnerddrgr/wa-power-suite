import { describe, expect, it } from 'vitest';
import { compareSemver, parseCustomUpdateJson, parseGitHubRelease } from '@shared/updater';

describe('updater', () => {
  it('compares semver versions accurately', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('v2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.10.0')).toBe(-1);
    expect(compareSemver('1.0', '1.0.0')).toBe(0);
  });

  it('parses GitHub release and picks browser-specific asset', () => {
    const payload = [
      { tag_name: 'v2.0.0-beta.1', prerelease: true },
      {
        tag_name: 'v1.4.0',
        html_url: 'https://github.com/u/r/releases/tag/v1.4.0',
        body: 'Novos recursos',
        assets: [
          { name: 'checksums.txt', browser_download_url: 'https://example.com/checksums.txt' },
          { name: 'wa-power-suite-v1.4.0-firefox.xpi', browser_download_url: 'https://example.com/ext-ff.xpi' },
          { name: 'wa-power-suite-v1.4.0.zip', browser_download_url: 'https://example.com/ext.zip' }
        ]
      }
    ];
    const chromeRes = parseGitHubRelease(payload, '1.0.0', 'chrome');
    expect(chromeRes.updateAvailable).toBe(true);
    expect(chromeRes.latestVersion).toBe('1.4.0');
    expect(chromeRes.downloadUrl).toBe('https://example.com/ext.zip');

    const ffRes = parseGitHubRelease(payload, '1.0.0', 'firefox');
    expect(ffRes.updateAvailable).toBe(true);
    expect(ffRes.latestVersion).toBe('1.4.0');
    expect(ffRes.downloadUrl).toBe('https://example.com/ext-ff.xpi');
  });

  it('handles up-to-date GitHub release', () => {
    const res = parseGitHubRelease({ tag_name: 'v1.0.0', html_url: 'https://example.com' }, '1.0.0');
    expect(res.updateAvailable).toBe(false);
    expect(res.error).toBeUndefined();
  });

  it('parses custom update.json for Chrome and Firefox', () => {
    const payload = {
      version: '1.2.0',
      downloadUrl: 'https://cdn.example.com/wa-power-suite-v1.2.0.zip',
      firefoxDownloadUrl: 'https://cdn.example.com/wa-power-suite-v1.2.0-firefox.xpi',
      sha256: 'aaa',
      firefoxSha256: 'bbb',
      changelog: 'Correções'
    };
    const chromeRes = parseCustomUpdateJson(payload, '1.1.0', 'chrome');
    expect(chromeRes.updateAvailable).toBe(true);
    expect(chromeRes.latestVersion).toBe('1.2.0');
    expect(chromeRes.downloadUrl).toBe(payload.downloadUrl);
    expect(chromeRes.sha256).toBe('aaa');

    const ffRes = parseCustomUpdateJson(payload, '1.1.0', 'firefox');
    expect(ffRes.updateAvailable).toBe(true);
    expect(ffRes.downloadUrl).toBe(payload.firefoxDownloadUrl);
    expect(ffRes.sha256).toBe('bbb');

    const invalid = parseCustomUpdateJson({}, '1.0.0');
    expect(invalid.updateAvailable).toBe(false);
    expect(invalid.error).toBeTruthy();
  });
});
