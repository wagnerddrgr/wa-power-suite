import crypto from 'node:crypto';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  decodePrivateKeyInput,
  deriveExtensionIdFromPrivateKey,
  packCrx3,
  verifyCrx3
} from '../scripts/crx3.mjs';

function makeTestPrivateKey(): string {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  });
  return privateKey;
}

describe('crx3 packer & verifier', () => {
  const pem = makeTestPrivateKey();
  const sampleZip = zipSync({
    'manifest.json': new TextEncoder().encode(JSON.stringify({ manifest_version: 3, name: 'Test', version: '1.0.0' })),
    'hello.txt': new TextEncoder().encode('wa-power-suite')
  });

  it('decodes both raw PEM and base64-encoded PEM inputs', () => {
    const b64 = Buffer.from(pem, 'utf8').toString('base64');
    expect(decodePrivateKeyInput(pem)).toContain('-----BEGIN PRIVATE KEY-----');
    expect(decodePrivateKeyInput(b64)).toContain('-----BEGIN PRIVATE KEY-----');
    expect(decodePrivateKeyInput(b64).trim()).toBe(pem.trim());
    expect(() => decodePrivateKeyInput('')).toThrow();
    expect(() => decodePrivateKeyInput('not-a-valid-key')).toThrow();
  });

  it('derives deterministic 32-char Chrome Extension IDs (a-p)', () => {
    const first = deriveExtensionIdFromPrivateKey(pem);
    const second = deriveExtensionIdFromPrivateKey(pem);
    expect(first.extensionId).toMatch(/^[a-p]{32}$/);
    expect(second.extensionId).toBe(first.extensionId);
  });

  it('packs and verifies a valid CRX3 buffer', () => {
    const packed = packCrx3(sampleZip, pem);
    expect(packed.extensionId).toMatch(/^[a-p]{32}$/);
    expect(packed.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(packed.crxBytes.subarray(0, 4).toString('ascii')).toBe('Cr24');

    const verified = verifyCrx3(packed.crxBytes);
    expect(verified.valid).toBe(true);
    expect(verified.extensionId).toBe(packed.extensionId);
    expect(verified.zipSize).toBe(sampleZip.byteLength);
  });

  it('rejects tampered CRX3 payloads', () => {
    const packed = packCrx3(sampleZip, pem);
    const tampered = Buffer.from(packed.crxBytes);
    tampered[tampered.length - 1] ^= 0xff;
    expect(verifyCrx3(tampered).valid).toBe(false);
  });
});
