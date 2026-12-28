export function decodePrivateKeyInput(raw: string): string;
export function deriveExtensionIdFromPrivateKey(privateKeyPem: string): {
  extensionId: string;
  crxIdBytes: Buffer;
  publicKeyDer: Buffer;
};
export function packCrx3(
  zipBytes: Uint8Array | Buffer,
  privateKeyPem: string
): {
  crxBytes: Buffer;
  extensionId: string;
  sha256: string;
};
export function verifyCrx3(crxBytes: Uint8Array | Buffer): {
  valid: boolean;
  extensionId: string;
  zipSize: number;
};
