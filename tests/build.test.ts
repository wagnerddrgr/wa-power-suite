import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyCrx3 } from '../scripts/crx3.mjs';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const distFirefoxDir = path.join(root, 'dist-firefox');
const releaseDir = path.join(root, 'release');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

describe('build artifacts', () => {
  it('produces valid Chrome MV3 manifest with all referenced files', () => {
    const manifestPath = path.join(distDir, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.update_url).toMatch(/^https:\/\/.*updates\.xml$/);
    expect(manifest.content_security_policy?.extension_pages).toContain("'wasm-unsafe-eval'");

    const requiredFiles = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      manifest.side_panel.default_path,
      ...Object.values(manifest.icons as Record<string, string>),
      ...manifest.content_scripts.flatMap((cs: { js?: string[]; css?: string[] }) => [
        ...(cs.js || []),
        ...(cs.css || [])
      ])
    ];

    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(distDir, rel)), `Missing dist/${rel}`).toBe(true);
    }
  });

  it('produces valid Firefox MV3 manifest with all referenced files', () => {
    const manifestPath = path.join(distFirefoxDir, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.update_url).toBeUndefined();
    expect(manifest.browser_specific_settings?.gecko?.id).toBeTruthy();
    expect(manifest.browser_specific_settings?.gecko?.strict_min_version).toBe('128.0');
    expect(manifest.browser_specific_settings?.gecko?.update_url).toMatch(
      /^https:\/\/.*firefox-updates\.json$/
    );
    expect(manifest.content_security_policy?.extension_pages).toContain("'wasm-unsafe-eval'");
    expect(manifest.background?.scripts).toEqual(['background.js']);
    expect(manifest.background?.service_worker).toBeUndefined();
    expect(manifest.sidebar_action?.default_panel).toBe('sidepanel.html');
    expect(manifest.side_panel).toBeUndefined();
    expect(manifest.permissions).not.toContain('sidePanel');
    expect(
      manifest.content_scripts.some((cs: { world?: string }) => cs.world === 'MAIN')
    ).toBe(true);

    const requiredFiles = [
      ...manifest.background.scripts,
      manifest.action.default_popup,
      manifest.sidebar_action.default_panel,
      ...Object.values(manifest.icons as Record<string, string>),
      ...Object.values(manifest.sidebar_action.default_icon as Record<string, string>),
      ...manifest.content_scripts.flatMap((cs: { js?: string[]; css?: string[] }) => [
        ...(cs.js || []),
        ...(cs.css || [])
      ])
    ];

    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(distFirefoxDir, rel)), `Missing dist-firefox/${rel}`).toBe(
        true
      );
    }
  });

  it('does not contain unsafe eval() in content/injected scripts or dynamic import()/DOM preload in background.js', () => {
    for (const dir of [distDir, distFirefoxDir]) {
      for (const file of ['content.js', 'early.js', 'injected.js']) {
        const code = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(code).not.toMatch(/\beval\s*\(/);
      }
      const bgCode = fs.readFileSync(path.join(dir, 'background.js'), 'utf8');
      expect(bgCode).not.toMatch(/\bimport\s*\(/);
      expect(bgCode).not.toContain('document.getElementsByTagName');
    }
  });

  it('generates Chrome zip, Firefox xpi, update.json, updates.xml and firefox-updates.json', () => {
    const zipPath = path.join(releaseDir, `wa-power-suite-v${pkg.version}.zip`);
    const xpiPath = path.join(releaseDir, `wa-power-suite-v${pkg.version}-firefox.xpi`);
    const jsonPath = path.join(releaseDir, 'update.json');
    const xmlPath = path.join(releaseDir, 'updates.xml');
    const ffJsonPath = path.join(releaseDir, 'firefox-updates.json');

    expect(fs.existsSync(zipPath)).toBe(true);
    expect(fs.statSync(zipPath).size).toBeGreaterThan(1024);
    expect(fs.existsSync(xpiPath)).toBe(true);
    expect(fs.statSync(xpiPath).size).toBeGreaterThan(1024);
    expect(fs.existsSync(jsonPath)).toBe(true);
    expect(fs.existsSync(xmlPath)).toBe(true);
    expect(fs.existsSync(ffJsonPath)).toBe(true);

    const updateJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(updateJson.version).toBe(pkg.version);
    expect(updateJson.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(updateJson.firefoxDownloadUrl).toContain(`wa-power-suite-v${pkg.version}-firefox.xpi`);
    expect(updateJson.firefoxSha256).toMatch(/^[a-f0-9]{64}$/);

    const ffManifest = JSON.parse(fs.readFileSync(path.join(distFirefoxDir, 'manifest.json'), 'utf8'));
    const ffId = ffManifest.browser_specific_settings.gecko.id;
    const ffUpdates = JSON.parse(fs.readFileSync(ffJsonPath, 'utf8'));
    expect(ffUpdates.addons?.[ffId]?.updates?.[0]?.version).toBe(pkg.version);
    expect(ffUpdates.addons?.[ffId]?.updates?.[0]?.update_link).toContain(
      `wa-power-suite-v${pkg.version}-firefox.xpi`
    );
    expect(ffUpdates.addons?.[ffId]?.updates?.[0]?.update_hash).toMatch(/^sha256:[a-f0-9]{64}$/);

    const crxPath = path.join(releaseDir, `wa-power-suite-v${pkg.version}.crx`);
    if (fs.existsSync(crxPath)) {
      const crxCheck = verifyCrx3(fs.readFileSync(crxPath));
      expect(crxCheck.valid).toBe(true);
      expect(crxCheck.extensionId).toMatch(/^[a-p]{32}$/);

      const xmlContent = fs.readFileSync(xmlPath, 'utf8');
      expect(xmlContent).toContain(`appid='${crxCheck.extensionId}'`);
    }

    const releaseFiles = fs.readdirSync(releaseDir);
    expect(releaseFiles.some((f) => f.endsWith('.sh') || f.endsWith('.reg'))).toBe(false);
  });

  it('keeps version synchronized across package, manifests, docs and release metadata', () => {
    const srcManifest = JSON.parse(fs.readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8'));
    const distManifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
    const ffManifest = JSON.parse(
      fs.readFileSync(path.join(distFirefoxDir, 'manifest.json'), 'utf8')
    );
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    const guide = fs.readFileSync(path.join(root, 'docs', 'como-instalar.html'), 'utf8');
    const updateJson = JSON.parse(fs.readFileSync(path.join(releaseDir, 'update.json'), 'utf8'));

    expect(srcManifest.version).toBe(pkg.version);
    expect(distManifest.version).toBe(pkg.version);
    expect(ffManifest.version).toBe(pkg.version);
    expect(updateJson.version).toBe(pkg.version);
    expect(readme).toContain(`**Versão:** \`${pkg.version}\``);
    expect(guide).toContain(`wa-power-suite-v${pkg.version}.zip`);
    expect(guide).toContain(`wa-power-suite-v${pkg.version}-firefox.xpi`);
  });
});
