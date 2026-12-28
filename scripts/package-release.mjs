import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const distFirefoxDir = path.join(root, 'dist-firefox');
const releaseDir = path.join(root, 'release');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

if (!fs.existsSync(distDir)) {
  throw new Error('Pasta dist/ não encontrada. Execute "npm run build" primeiro.');
}
if (!fs.existsSync(distFirefoxDir)) {
  throw new Error('Pasta dist-firefox/ não encontrada. Execute "npm run build" primeiro.');
}

fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });

function collectFiles(dir, base = dir, acc = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(base, fullPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      collectFiles(fullPath, base, acc);
    } else if (entry.isFile()) {
      acc[relPath] = new Uint8Array(fs.readFileSync(fullPath));
    }
  }
  return acc;
}

const chromeFiles = collectFiles(distDir);
const chromeZipBytes = zipSync(chromeFiles, { level: 6 });
const zipName = `wa-power-suite-v${pkg.version}.zip`;
fs.writeFileSync(path.join(releaseDir, zipName), chromeZipBytes);
const sha256 = crypto.createHash('sha256').update(chromeZipBytes).digest('hex');

const firefoxFiles = collectFiles(distFirefoxDir);
const firefoxXpiBytes = zipSync(firefoxFiles, { level: 6 });
const xpiName = `wa-power-suite-v${pkg.version}-firefox.xpi`;
fs.writeFileSync(path.join(releaseDir, xpiName), firefoxXpiBytes);
const firefoxSha256 = crypto.createHash('sha256').update(firefoxXpiBytes).digest('hex');

const baseUrl =
  process.env.UPDATE_BASE_URL ||
  'https://github.com/wagnerddrgr/wa-power-suite/releases/download/v' + pkg.version;
const extensionId = process.env.CHROME_EXTENSION_ID || 'SUBSTITUA_PELO_ID_DA_EXTENSAO';
const firefoxExtensionId = process.env.FIREFOX_EXTENSION_ID || 'wa-power-suite@local.extension';

const updateJson = {
  name: 'WA Power Suite',
  version: pkg.version,
  releasedAt: new Date().toISOString(),
  downloadUrl: `${baseUrl}/${zipName}`,
  firefoxDownloadUrl: `${baseUrl}/${xpiName}`,
  releaseUrl: `${baseUrl}`,
  changelog: `Versão ${pkg.version} — Build de release (Chrome e Firefox).`,
  sha256,
  firefoxSha256,
  minChromeVersion: '114',
  minFirefoxVersion: '128.0'
};

fs.writeFileSync(
  path.join(releaseDir, 'update.json'),
  JSON.stringify(updateJson, null, 2) + '\n',
  'utf8'
);

const updatesXml = `<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='${extensionId}'>
    <updatecheck codebase='${baseUrl}/wa-power-suite-v${pkg.version}.crx' version='${pkg.version}' />
  </app>
</gupdate>
`;

fs.writeFileSync(path.join(releaseDir, 'updates.xml'), updatesXml, 'utf8');

const firefoxUpdatesJson = {
  addons: {
    [firefoxExtensionId]: {
      updates: [
        {
          version: pkg.version,
          update_link: `${baseUrl}/${xpiName}`,
          applications: {
            gecko: {
              strict_min_version: '128.0'
            }
          }
        }
      ]
    }
  }
};

fs.writeFileSync(
  path.join(releaseDir, 'firefox-updates.json'),
  JSON.stringify(firefoxUpdatesJson, null, 2) + '\n',
  'utf8'
);

const installGuideSrc = path.join(root, 'docs', 'como-instalar.html');
if (fs.existsSync(installGuideSrc)) {
  fs.copyFileSync(installGuideSrc, path.join(releaseDir, 'COMO-INSTALAR.html'));
}

console.log(`[package] Release gerada em release/:`);
console.log(`  - ${zipName} (${(chromeZipBytes.byteLength / 1024).toFixed(1)} KB, sha256: ${sha256.slice(0, 12)}...)`);
console.log(`  - ${xpiName} (${(firefoxXpiBytes.byteLength / 1024).toFixed(1)} KB, sha256: ${firefoxSha256.slice(0, 12)}...)`);
console.log(`  - update.json`);
console.log(`  - updates.xml`);
console.log(`  - firefox-updates.json`);
if (fs.existsSync(installGuideSrc)) {
  console.log(`  - COMO-INSTALAR.html`);
}
