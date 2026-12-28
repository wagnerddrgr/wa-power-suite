import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { decodePrivateKeyInput, packCrx3 } from './crx3.mjs';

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

const defaultRepo = 'wagnerddrgr/wa-power-suite';
const baseUrl =
  process.env.UPDATE_BASE_URL ||
  `https://github.com/${defaultRepo}/releases/download/v${pkg.version}`;
const updatesXmlUrl =
  process.env.CHROME_UPDATE_URL && process.env.CHROME_UPDATE_URL !== 'none'
    ? process.env.CHROME_UPDATE_URL
    : `https://github.com/${defaultRepo}/releases/latest/download/updates.xml`;
const firefoxExtensionId = process.env.FIREFOX_EXTENSION_ID || 'wa-power-suite@local.extension';

// Optional CRX3 signing (via CRX_PRIVATE_KEY secret, CRX_PRIVATE_KEY_PATH, or local .keys/wa-power-suite.pem)
let privateKeyPem = null;
if (process.env.CRX_PRIVATE_KEY && process.env.CRX_PRIVATE_KEY.trim()) {
  privateKeyPem = decodePrivateKeyInput(process.env.CRX_PRIVATE_KEY);
} else if (process.env.CRX_PRIVATE_KEY_PATH && fs.existsSync(process.env.CRX_PRIVATE_KEY_PATH)) {
  privateKeyPem = decodePrivateKeyInput(fs.readFileSync(process.env.CRX_PRIVATE_KEY_PATH, 'utf8'));
} else {
  const defaultKeyPath = path.join(root, '.keys', 'wa-power-suite.pem');
  if (fs.existsSync(defaultKeyPath)) {
    privateKeyPem = decodePrivateKeyInput(fs.readFileSync(defaultKeyPath, 'utf8'));
  }
}

let extensionId = process.env.CHROME_EXTENSION_ID || 'CONFIGURE_CRX_PRIVATE_KEY';
let crxName = `wa-power-suite-v${pkg.version}.crx`;
let crxSha256 = undefined;
let crxGenerated = false;

if (privateKeyPem) {
  const packed = packCrx3(chromeZipBytes, privateKeyPem);
  extensionId = packed.extensionId;
  crxSha256 = packed.sha256;
  fs.writeFileSync(path.join(releaseDir, crxName), packed.crxBytes);
  crxGenerated = true;

  const policyObj = {
    ExtensionSettings: {
      [extensionId]: {
        installation_mode: 'normal_installed',
        update_url: updatesXmlUrl
      }
    }
  };
  const policyJson = JSON.stringify(policyObj, null, 2);

  // Linux installer script
  const linuxInstall = `#!/usr/bin/env bash
set -euo pipefail

if [[ "\${EUID}" -ne 0 ]]; then
  echo "Execute com sudo: sudo bash $0" >&2
  exit 1
fi

POLICY_FILE="wa-power-suite.json"
POLICY_JSON='${policyJson.replace(/'/g, `'\\''`)}'

TARGET_DIRS=("/etc/opt/chrome/policies/managed")
for extra in "/etc/chromium/policies/managed" "/etc/brave/policies/managed" "/etc/opt/edge/policies/managed"; do
  parent="$(dirname "$extra")"
  if [[ -d "$parent" || -d "$extra" ]]; then
    TARGET_DIRS+=("$extra")
  fi
done

for dir in "\${TARGET_DIRS[@]}"; do
  mkdir -p "$dir"
  printf '%s\\n' "$POLICY_JSON" > "$dir/$POLICY_FILE"
  chmod 644 "$dir/$POLICY_FILE"
  echo "[OK] Política instalada em $dir/$POLICY_FILE"
done

echo ""
echo "Extension ID: ${extensionId}"
echo "Update URL:   ${updatesXmlUrl}"
echo "Reinicie o navegador (ou acesse chrome://policy e clique em 'Recarregar políticas')."
`;
  const linuxInstallPath = path.join(releaseDir, 'instalar-autoupdate-chrome-linux.sh');
  fs.writeFileSync(linuxInstallPath, linuxInstall, { encoding: 'utf8', mode: 0o755 });

  // Linux uninstaller script
  const linuxUninstall = `#!/usr/bin/env bash
set -euo pipefail

if [[ "\${EUID}" -ne 0 ]]; then
  echo "Execute com sudo: sudo bash $0" >&2
  exit 1
fi

POLICY_FILE="wa-power-suite.json"
for dir in "/etc/opt/chrome/policies/managed" "/etc/chromium/policies/managed" "/etc/brave/policies/managed" "/etc/opt/edge/policies/managed"; do
  if [[ -f "$dir/$POLICY_FILE" ]]; then
    rm -f "$dir/$POLICY_FILE"
    echo "[OK] Removido $dir/$POLICY_FILE"
  fi
done

echo "Reinicie o navegador (ou recarregue chrome://policy)."
`;
  const linuxUninstallPath = path.join(releaseDir, 'desinstalar-autoupdate-chrome-linux.sh');
  fs.writeFileSync(linuxUninstallPath, linuxUninstall, { encoding: 'utf8', mode: 0o755 });

  // Windows Registry installer (.reg, CRLF)
  const extSettingsCompact = JSON.stringify({
    [extensionId]: {
      installation_mode: 'normal_installed',
      update_url: updatesXmlUrl
    }
  });
  const regEscaped = extSettingsCompact.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const winInstall = [
    'Windows Registry Editor Version 5.00',
    '',
    '; WA Power Suite — Auto-update nativo via politica local do Chrome',
    `; Extension ID: ${extensionId}`,
    `; Update URL: ${updatesXmlUrl}`,
    '; AVISO: No Windows, o Chrome aceita politicas para extensoes fora da loja',
    '; apenas em maquinas ingressadas em dominio (Active Directory / Entra ID / MDM).',
    '; Em PCs domesticos sem dominio, use o pacote .zip manual.',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome]',
    `"ExtensionSettings"="${regEscaped}"`,
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(releaseDir, 'instalar-autoupdate-chrome-windows.reg'), winInstall, 'utf8');

  // Windows Registry uninstaller (.reg, CRLF)
  const winUninstall = [
    'Windows Registry Editor Version 5.00',
    '',
    '; Remove a politica local ExtensionSettings do WA Power Suite',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome]',
    '"ExtensionSettings"=-',
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(releaseDir, 'desinstalar-autoupdate-chrome-windows.reg'), winUninstall, 'utf8');
}

const updateJson = {
  name: 'WA Power Suite',
  version: pkg.version,
  releasedAt: new Date().toISOString(),
  downloadUrl: `${baseUrl}/${zipName}`,
  firefoxDownloadUrl: `${baseUrl}/${xpiName}`,
  ...(crxGenerated
    ? {
        crxDownloadUrl: `${baseUrl}/${crxName}`,
        crxSha256,
        chromeExtensionId: extensionId
      }
    : {}),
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
    <updatecheck codebase='${baseUrl}/${crxName}' version='${pkg.version}' />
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
          update_hash: `sha256:${firefoxSha256}`,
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
if (crxGenerated) {
  const crxSize = fs.statSync(path.join(releaseDir, crxName)).size;
  console.log(`  - ${crxName} (${(crxSize / 1024).toFixed(1)} KB, id: ${extensionId}, sha256: ${crxSha256.slice(0, 12)}...)`);
  console.log(`  - instalar-autoupdate-chrome-linux.sh / desinstalar-autoupdate-chrome-linux.sh`);
  console.log(`  - instalar-autoupdate-chrome-windows.reg / desinstalar-autoupdate-chrome-windows.reg`);
} else {
  console.warn(
    `[package] AVISO: CRX não assinado (CRX_PRIVATE_KEY não configurada). Execute "npm run crx:keygen" localmente e configure o secret CRX_PRIVATE_KEY no GitHub Actions.`
  );
}
console.log(`  - update.json`);
console.log(`  - updates.xml`);
console.log(`  - firefox-updates.json`);
if (fs.existsSync(installGuideSrc)) {
  console.log(`  - COMO-INSTALAR.html`);
}
