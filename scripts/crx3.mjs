import crypto from 'node:crypto';

const CRX3_MAGIC = Buffer.from('Cr24', 'ascii');
const CRX3_VERSION = 3;
const CRX3_SIGNED_DATA_PREFIX = Buffer.from('CRX3 SignedData\0', 'ascii');

function encodeVarint(value) {
  let n = BigInt(value);
  const bytes = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function encodeLengthDelimitedField(fieldNumber, wireData) {
  const tag = (fieldNumber << 3) | 2;
  return Buffer.concat([encodeVarint(tag), encodeVarint(wireData.length), wireData]);
}

function readVarint(buf, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: Number(result), nextOffset: pos };
    }
    shift += 7n;
    if (shift > 64n) throw new Error('Invalid protobuf varint');
  }
  throw new Error('Truncated protobuf varint');
}

function parseLengthDelimitedFields(buf) {
  const fields = [];
  let offset = 0;
  while (offset < buf.length) {
    const tag = readVarint(buf, offset);
    offset = tag.nextOffset;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x7;
    if (wireType === 2) {
      const len = readVarint(buf, offset);
      offset = len.nextOffset;
      const end = offset + len.value;
      if (end > buf.length) throw new Error(`Truncated protobuf field ${fieldNumber}`);
      fields.push({ fieldNumber, data: buf.subarray(offset, end) });
      offset = end;
    } else if (wireType === 0) {
      const v = readVarint(buf, offset);
      offset = v.nextOffset;
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
  }
  return fields;
}

function crxIdBytesToExtensionId(crxIdBytes) {
  let id = '';
  for (let i = 0; i < 16; i++) {
    const b = crxIdBytes[i];
    id += String.fromCharCode(97 + ((b >> 4) & 0x0f));
    id += String.fromCharCode(97 + (b & 0x0f));
  }
  return id;
}

function uint32LE(value) {
  const buf = Buffer.allocUnsafe(4);
  buf.writeUInt32LE(value >>> 0, 0);
  return buf;
}

export function decodePrivateKeyInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Chave privada CRX vazia.');
  }
  if (trimmed.includes('-----BEGIN ')) {
    return trimmed.replace(/\\n/g, '\n') + '\n';
  }
  const decoded = Buffer.from(trimmed.replace(/\s+/g, ''), 'base64').toString('utf8').trim();
  if (!decoded.includes('-----BEGIN ')) {
    throw new Error('CRX_PRIVATE_KEY inválida: informe um PEM válido ou PEM em base64.');
  }
  return decoded + '\n';
}

export function deriveExtensionIdFromPrivateKey(privateKeyPem) {
  const privKey = crypto.createPrivateKey(decodePrivateKeyInput(privateKeyPem));
  const pubKey = crypto.createPublicKey(privKey);
  const publicKeyDer = pubKey.export({ type: 'spki', format: 'der' });
  const crxIdBytes = crypto.createHash('sha256').update(publicKeyDer).digest().subarray(0, 16);
  const extensionId = crxIdBytesToExtensionId(crxIdBytes);
  return { extensionId, crxIdBytes, publicKeyDer };
}

export function packCrx3(zipBytes, privateKeyPem) {
  const pem = decodePrivateKeyInput(privateKeyPem);
  const zipBuffer = Buffer.isBuffer(zipBytes) ? zipBytes : Buffer.from(zipBytes);
  const { extensionId, crxIdBytes, publicKeyDer } = deriveExtensionIdFromPrivateKey(pem);

  // SignedData { bytes crx_id = 1; }
  const signedHeaderData = encodeLengthDelimitedField(1, crxIdBytes);

  // Signature over: "CRX3 SignedData\0" + uint32LE(signedHeaderData.length) + signedHeaderData + zip
  const toSign = Buffer.concat([
    CRX3_SIGNED_DATA_PREFIX,
    uint32LE(signedHeaderData.length),
    signedHeaderData,
    zipBuffer
  ]);
  const signature = crypto.sign('RSA-SHA256', toSign, pem);

  // AsymmetricKeyProof { bytes public_key = 1; bytes signature = 2; }
  const proof = Buffer.concat([
    encodeLengthDelimitedField(1, publicKeyDer),
    encodeLengthDelimitedField(2, signature)
  ]);

  // CrxFileHeader { repeated AsymmetricKeyProof sha256_with_rsa = 2; bytes signed_header_data = 10000; }
  const headerBytes = Buffer.concat([
    encodeLengthDelimitedField(2, proof),
    encodeLengthDelimitedField(10000, signedHeaderData)
  ]);

  const crxBytes = Buffer.concat([
    CRX3_MAGIC,
    uint32LE(CRX3_VERSION),
    uint32LE(headerBytes.length),
    headerBytes,
    zipBuffer
  ]);

  const sha256 = crypto.createHash('sha256').update(crxBytes).digest('hex');
  return { crxBytes, extensionId, sha256 };
}

export function verifyCrx3(crxBytes) {
  const buf = Buffer.isBuffer(crxBytes) ? crxBytes : Buffer.from(crxBytes);
  if (buf.length < 16) return { valid: false, extensionId: '', zipSize: 0 };
  if (!buf.subarray(0, 4).equals(CRX3_MAGIC)) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }
  const version = buf.readUInt32LE(4);
  if (version !== CRX3_VERSION) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }
  const headerLen = buf.readUInt32LE(8);
  const zipOffset = 12 + headerLen;
  if (zipOffset >= buf.length) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  const headerBytes = buf.subarray(12, zipOffset);
  const zipBuffer = buf.subarray(zipOffset);
  // Confirm ZIP local file header magic (PK\x03\x04)
  if (
    zipBuffer.length < 4 ||
    zipBuffer[0] !== 0x50 ||
    zipBuffer[1] !== 0x4b ||
    zipBuffer[2] !== 0x03 ||
    zipBuffer[3] !== 0x04
  ) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  let headerFields;
  try {
    headerFields = parseLengthDelimitedFields(headerBytes);
  } catch {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  const signedHeaderField = headerFields.find((f) => f.fieldNumber === 10000);
  const proofField = headerFields.find((f) => f.fieldNumber === 2);
  if (!signedHeaderField || !proofField) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  let signedDataFields;
  let proofFields;
  try {
    signedDataFields = parseLengthDelimitedFields(signedHeaderField.data);
    proofFields = parseLengthDelimitedFields(proofField.data);
  } catch {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  const crxIdField = signedDataFields.find((f) => f.fieldNumber === 1);
  const pubKeyField = proofFields.find((f) => f.fieldNumber === 1);
  const sigField = proofFields.find((f) => f.fieldNumber === 2);
  if (!crxIdField || crxIdField.data.length !== 16 || !pubKeyField || !sigField) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  const expectedCrxId = crypto.createHash('sha256').update(pubKeyField.data).digest().subarray(0, 16);
  if (!expectedCrxId.equals(crxIdField.data)) {
    return { valid: false, extensionId: '', zipSize: 0 };
  }

  const toVerify = Buffer.concat([
    CRX3_SIGNED_DATA_PREFIX,
    uint32LE(signedHeaderField.data.length),
    signedHeaderField.data,
    zipBuffer
  ]);

  let valid = false;
  try {
    const pubKeyObj = crypto.createPublicKey({
      key: pubKeyField.data,
      format: 'der',
      type: 'spki'
    });
    valid = crypto.verify('RSA-SHA256', toVerify, pubKeyObj, sigField.data);
  } catch {
    valid = false;
  }

  return {
    valid,
    extensionId: crxIdBytesToExtensionId(crxIdField.data),
    zipSize: zipBuffer.length
  };
}
