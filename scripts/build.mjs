import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const distFirefoxDir = path.join(root, 'dist-firefox');
const iconsDir = path.join(root, 'public', 'icons');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const targetArg = process.argv.find((a) => a.startsWith('--target='));
const targetMode = targetArg ? targetArg.split('=')[1] : 'all';
const buildChrome = targetMode === 'all' || targetMode === 'chrome';
const buildFirefox = targetMode === 'all' || targetMode === 'firefox';

if (!buildChrome && !buildFirefox) {
  throw new Error(`Target inválido "${targetMode}". Use --target=chrome, --target=firefox ou omita.`);
}

const viteTarget = ['chrome114', 'firefox128'];
const DEFAULT_REPO = 'wagnerddrgr/wa-power-suite';
const DEFAULT_CHROME_UPDATE_URL = `https://github.com/${DEFAULT_REPO}/releases/latest/download/updates.xml`;
const DEFAULT_FIREFOX_UPDATE_URL = `https://github.com/${DEFAULT_REPO}/releases/latest/download/firefox-updates.json`;

if (!fs.existsSync(path.join(iconsDir, 'icon-128.png'))) {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'generate-icons.mjs')], {
    stdio: 'inherit'
  });
}

function buildFirefoxManifest(baseManifest) {
  const manifest = structuredClone(baseManifest);
  manifest.version = pkg.version;

  // Firefox uses sidebar_action instead of side_panel / sidePanel permission
  delete manifest.side_panel;
  if (Array.isArray(manifest.permissions)) {
    manifest.permissions = manifest.permissions.filter((p) => p !== 'sidePanel');
  }

  // Firefox MV3 uses non-persistent background event pages with ES module support
  manifest.background = {
    scripts: ['background.js'],
    type: 'module'
  };

  manifest.sidebar_action = {
    default_title: 'WA Power Suite',
    default_panel: 'sidepanel.html',
    default_icon: {
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png'
    }
  };

  // Firefox uses browser_specific_settings.gecko.update_url, not top-level update_url
  delete manifest.update_url;

  const gecko = {
    id: process.env.FIREFOX_EXTENSION_ID || 'wa-power-suite@local.extension',
    strict_min_version: '128.0'
  };
  const firefoxUpdateUrl =
    process.env.FIREFOX_UPDATE_URL === 'none'
      ? ''
      : process.env.FIREFOX_UPDATE_URL || DEFAULT_FIREFOX_UPDATE_URL;
  if (firefoxUpdateUrl && firefoxUpdateUrl.startsWith('https://')) {
    gecko.update_url = firefoxUpdateUrl;
  }

  manifest.browser_specific_settings = { gecko };
  return manifest;
}

function copyDirRecursive(src, dest, skipRel = new Set()) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    const rel = path.relative(src, srcPath).replace(/\\/g, '/');
    if (skipRel.has(rel)) continue;
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const outDir = buildChrome ? distDir : distFirefoxDir;
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const sharedAlias = {
  '@shared': path.join(root, 'src', 'shared'),
  '@aac-wasm': path.join(root, 'node_modules', '@audio', 'encode-aac', 'src', 'aac.wasm.js')
};

// 1) App pages (Popup + SidePanel)
console.log('[build] 1/5 Popup & SidePanel...');
await build({
  root,
  base: './',
  configFile: false,
  plugins: [react()],
  resolve: { alias: sharedAlias },
  build: {
    outDir,
    emptyOutDir: false,
    target: viteTarget,
    minify: 'esbuild',
    rollupOptions: {
      input: {
        popup: path.join(root, 'src', 'ui', 'popup.html'),
        sidepanel: path.join(root, 'src', 'ui', 'sidepanel.html')
      },
      output: {
        format: 'es',
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]'
      }
    }
  }
});

// Move popup.html and sidepanel.html to output root and fix relative asset paths
for (const page of ['popup.html', 'sidepanel.html']) {
  const nestedPath = path.join(outDir, 'src', 'ui', page);
  const rootPath = path.join(outDir, page);
  if (fs.existsSync(nestedPath)) {
    let html = fs.readFileSync(nestedPath, 'utf8');
    html = html.replace(/(["'])\.\.\/\.\.\/assets\//g, '$1./assets/');
    fs.writeFileSync(rootPath, html, 'utf8');
  }
}
fs.rmSync(path.join(outDir, 'src'), { recursive: true, force: true });

// 2) Background Service Worker (standalone single-file ESM: zero dynamic import(), zero DOM preload helper)
console.log('[build] 2/5 Background Service Worker (ESM standalone)...');
await build({
  root,
  configFile: false,
  resolve: { alias: sharedAlias },
  build: {
    outDir,
    emptyOutDir: false,
    target: viteTarget,
    minify: 'esbuild',
    modulePreload: false,
    lib: {
      entry: path.join(root, 'src', 'background', 'index.ts'),
      formats: ['es'],
      fileName: () => 'background.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});

// 3) Content script principal (IIFE, com React + Shadow DOM CSS inline)
console.log('[build] 3/5 Content Script (IIFE)...');
await build({
  root,
  configFile: false,
  plugins: [react()],
  resolve: { alias: sharedAlias },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production')
  },
  build: {
    outDir,
    emptyOutDir: false,
    target: viteTarget,
    minify: 'esbuild',
    lib: {
      entry: path.join(root, 'src', 'content', 'index.tsx'),
      formats: ['iife'],
      name: 'WAPowerSuiteContent',
      fileName: () => 'content.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});

// 4) Early content script (IIFE)
console.log('[build] 4/5 Early Content Script (IIFE)...');
await build({
  root,
  configFile: false,
  resolve: { alias: sharedAlias },
  build: {
    outDir,
    emptyOutDir: false,
    target: viteTarget,
    minify: 'esbuild',
    lib: {
      entry: path.join(root, 'src', 'content', 'early.ts'),
      formats: ['iife'],
      name: 'WAPowerSuiteEarly',
      fileName: () => 'early.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});

// 5) MAIN world bridge (IIFE, zero React)
console.log('[build] 5/5 MAIN World Bridge (IIFE)...');
await build({
  root,
  configFile: false,
  resolve: { alias: sharedAlias },
  build: {
    outDir,
    emptyOutDir: false,
    target: viteTarget,
    minify: 'esbuild',
    lib: {
      entry: path.join(root, 'src', 'injected', 'index.ts'),
      formats: ['iife'],
      name: 'WAPowerSuiteInjected',
      fileName: () => 'injected.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});

// Copy privacy.css and icons
fs.copyFileSync(
  path.join(root, 'src', 'content', 'privacy.css'),
  path.join(outDir, 'privacy.css')
);

const outIcons = path.join(outDir, 'icons');
fs.mkdirSync(outIcons, { recursive: true });
for (const file of fs.readdirSync(iconsDir)) {
  fs.copyFileSync(path.join(iconsDir, file), path.join(outIcons, file));
}

const baseManifest = JSON.parse(
  fs.readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8')
);

if (buildChrome) {
  const chromeManifest = structuredClone(baseManifest);
  chromeManifest.version = pkg.version;
  const chromeUpdateUrl =
    process.env.CHROME_UPDATE_URL === 'none'
      ? ''
      : process.env.CHROME_UPDATE_URL || DEFAULT_CHROME_UPDATE_URL;
  if (chromeUpdateUrl && chromeUpdateUrl.startsWith('https://')) {
    chromeManifest.update_url = chromeUpdateUrl;
  }
  fs.writeFileSync(
    path.join(distDir, 'manifest.json'),
    JSON.stringify(chromeManifest, null, 2),
    'utf8'
  );
}

if (buildFirefox) {
  if (buildChrome) {
    fs.rmSync(distFirefoxDir, { recursive: true, force: true });
    copyDirRecursive(distDir, distFirefoxDir, new Set(['manifest.json']));
  }
  const firefoxManifest = buildFirefoxManifest(baseManifest);
  fs.writeFileSync(
    path.join(distFirefoxDir, 'manifest.json'),
    JSON.stringify(firefoxManifest, null, 2),
    'utf8'
  );
}

const builtTargets = [
  buildChrome ? 'dist/ (Chrome)' : null,
  buildFirefox ? 'dist-firefox/ (Firefox 128+)' : null
].filter(Boolean);
console.log(`[build] Concluído v${pkg.version} em ${builtTargets.join(' e ')}`);
