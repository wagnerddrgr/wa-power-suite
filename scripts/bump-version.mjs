import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);

if (args.includes('--no-bump') || process.env.NO_BUMP === '1') {
  console.log('[version] Bump ignorado (--no-bump / NO_BUMP=1).');
  process.exit(0);
}

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const currentVersion = String(pkg.version || '1.0.0').trim();

function parseSemver(v) {
  const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) {
    throw new Error(`Versão semver inválida: "${v}" (esperado X.Y.Z).`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function computeNextVersion(curr) {
  if (args.includes('--sync-only')) {
    parseSemver(curr);
    return { next: curr, reason: 'sync-only' };
  }

  const setArg = args.find((a) => a.startsWith('--set='));
  if (setArg) {
    const val = setArg.slice('--set='.length).trim();
    parseSemver(val);
    return { next: val, reason: 'set' };
  }

  const typeArg = args.find((a) => a.startsWith('--type='));
  const type = typeArg ? typeArg.slice('--type='.length).trim() : 'patch';
  const [major, minor, patch] = parseSemver(curr);

  if (type === 'major') return { next: `${major + 1}.0.0`, reason: 'major' };
  if (type === 'minor') return { next: `${major}.${minor + 1}.0`, reason: 'minor' };
  if (type === 'patch') return { next: `${major}.${minor}.${patch + 1}`, reason: 'patch' };

  throw new Error(`Tipo de bump inválido: "${type}". Use patch, minor ou major.`);
}

const { next: nextVersion, reason } = computeNextVersion(currentVersion);
const updatedFiles = [];

// 1) package.json
if (pkg.version !== nextVersion) {
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  updatedFiles.push('package.json');
}

// 2) package-lock.json
const lockPath = path.join(root, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  let changed = false;
  if (lock.version !== nextVersion) {
    lock.version = nextVersion;
    changed = true;
  }
  if (lock.packages && lock.packages[''] && lock.packages[''].version !== nextVersion) {
    lock.packages[''].version = nextVersion;
    changed = true;
  }
  if (changed) {
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
    updatedFiles.push('package-lock.json');
  }
}

// 3) src/manifest.json
const manifestPath = path.join(root, 'src', 'manifest.json');
if (fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== nextVersion) {
    manifest.version = nextVersion;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    updatedFiles.push('src/manifest.json');
  }
}

// 4) README.md
const readmePath = path.join(root, 'README.md');
if (fs.existsSync(readmePath)) {
  const readme = fs.readFileSync(readmePath, 'utf8');
  const nextReadme = readme.replace(
    /\*\*Versão:\*\*\s*`[0-9]+\.[0-9]+\.[0-9]+`/,
    `**Versão:** \`${nextVersion}\``
  );
  if (nextReadme !== readme) {
    fs.writeFileSync(readmePath, nextReadme, 'utf8');
    updatedFiles.push('README.md');
  }
}

// 5) docs/como-instalar.html
const guidePath = path.join(root, 'docs', 'como-instalar.html');
if (fs.existsSync(guidePath)) {
  const guide = fs.readFileSync(guidePath, 'utf8');
  const nextGuide = guide
    .replace(/wa-power-suite-v\d+\.\d+\.\d+\.zip/g, `wa-power-suite-v${nextVersion}.zip`)
    .replace(
      /wa-power-suite-v\d+\.\d+\.\d+-firefox\.xpi/g,
      `wa-power-suite-v${nextVersion}-firefox.xpi`
    );
  if (nextGuide !== guide) {
    fs.writeFileSync(guidePath, nextGuide, 'utf8');
    updatedFiles.push('docs/como-instalar.html');
  }
}

console.log(
  `[version] ${currentVersion} -> ${nextVersion} (${reason})` +
    (updatedFiles.length ? ` | Atualizados: ${updatedFiles.join(', ')}` : ' | Já sincronizado')
);
