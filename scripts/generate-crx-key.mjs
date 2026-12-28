import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deriveExtensionIdFromPrivateKey } from './crx3.mjs';

const root = process.cwd();
const keysDir = path.join(root, '.keys');
const keyPath = path.join(keysDir, 'wa-power-suite.pem');
const force = process.argv.includes('--force');

if (fs.existsSync(keyPath) && !force) {
  const existingPem = fs.readFileSync(keyPath, 'utf8');
  const { extensionId } = deriveExtensionIdFromPrivateKey(existingPem);
  console.log(`[crx:keygen] Chave já existente em ${path.relative(root, keyPath)}`);
  console.log(`[crx:keygen] Chrome Extension ID: ${extensionId}`);
  console.log('[crx:keygen] Use --force somente se quiser gerar uma NOVA identidade (quebra updates antigos).');
  process.exit(0);
}

fs.mkdirSync(keysDir, { recursive: true });
const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: {
    type: 'pkcs8',
    format: 'pem'
  },
  publicKeyEncoding: {
    type: 'spki',
    format: 'pem'
  }
});

fs.writeFileSync(keyPath, privateKey, { encoding: 'utf8', mode: 0o600 });
const { extensionId } = deriveExtensionIdFromPrivateKey(privateKey);

console.log(`[crx:keygen] Nova chave RSA-2048 criada em ${path.relative(root, keyPath)} (ignorada pelo Git)`);
console.log(`[crx:keygen] Chrome Extension ID: ${extensionId}`);
console.log('[crx:keygen] Para habilitar assinatura automática no GitHub Actions:');
console.log('  1. Copie o conteúdo de .keys/wa-power-suite.pem');
console.log('  2. Acesse GitHub -> Settings -> Secrets and variables -> Actions -> New repository secret');
console.log('  3. Nome: CRX_PRIVATE_KEY | Valor: conteúdo PEM (ou base64 do PEM)');
