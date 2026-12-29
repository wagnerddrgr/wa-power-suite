import createAacWasm, { type AacWasmModule } from '@aac-wasm';
import { base64ToBytes, bytesToBase64, int16ToFloat32 } from '@shared/aacAdts';

interface AacSession {
  handle: number;
  sampleRate: number;
  channels: number;
  lastUsedAt: number;
}

const sessions = new Map<string, AacSession>();
const SESSION_TTL_MS = 10 * 60 * 1000;

let wasmModulePromise: Promise<AacWasmModule> | null = null;

function getWasmModule(): Promise<AacWasmModule> {
  if (!wasmModulePromise) {
    wasmModulePromise = createAacWasm().catch((err) => {
      wasmModulePromise = null;
      throw err;
    });
  }
  return wasmModulePromise;
}

function drainOutput(m: AacWasmModule, handle: number): Uint8Array {
  const len = m._ae_output_len(handle);
  if (!len) return new Uint8Array(0);
  const ptr = m._ae_output_ptr(handle);
  const out = m.HEAPU8.slice(ptr, ptr + len);
  m._ae_output_reset(handle);
  return out;
}

function destroySession(m: AacWasmModule | null, session: AacSession): void {
  if (!m) return;
  try {
    m._ae_destroy(session.handle);
  } catch {
    // Ignore cleanup errors
  }
}

function pruneStaleSessions(m: AacWasmModule): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastUsedAt > SESSION_TTL_MS) {
      destroySession(m, session);
      sessions.delete(id);
    }
  }
}

export async function initAacSession(
  sampleRate: number,
  channels = 1,
  bitrateKbps = 96
): Promise<{ sessionId: string; sampleRate: number; channels: number }> {
  const sr = Math.round(Number(sampleRate) || 48000);
  const ch = Math.max(1, Math.min(2, Math.round(Number(channels) || 1)));
  const kbps = Math.max(32, Math.min(320, Math.round(Number(bitrateKbps) || 96)));

  const m = await getWasmModule();
  pruneStaleSessions(m);

  const handle = m._ae_create(sr, ch, kbps * 1000);
  if (!handle) {
    throw new Error(
      `Encoder AAC-LC rejeitou sampleRate=${sr}, channels=${ch}, bitrate=${kbps} (erro ${m._ae_error()})`
    );
  }

  const sessionId = `aac-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  sessions.set(sessionId, {
    handle,
    sampleRate: sr,
    channels: ch,
    lastUsedAt: Date.now()
  });

  return { sessionId, sampleRate: sr, channels: ch };
}

export async function encodeAacChunk(
  sessionId: string,
  pcmInt16Base64: string
): Promise<string> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('Sessão do encoder AAC não encontrada.');
  session.lastUsedAt = Date.now();

  const rawBytes = base64ToBytes(pcmInt16Base64);
  if (rawBytes.byteLength < 2) return '';

  const m = await getWasmModule();
  const aligned = new Int16Array(
    rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + (rawBytes.byteLength & ~1))
  );
  const f32 = int16ToFloat32(aligned);
  const n = f32.length;
  if (!n) return '';

  // Read HEAPF32 after _ae_input in case WASM memory grew
  const offset = m._ae_input(session.handle, n) >> 2;
  const heap = m.HEAPF32;
  for (let c = 0; c < session.channels; c++) {
    heap.set(f32, offset + c * n);
  }

  const rc = m._ae_encode(session.handle, n);
  if (rc < 0) {
    throw new Error(`Falha ao codificar áudio AAC-LC (erro FFmpeg ${rc}).`);
  }

  return bytesToBase64(drainOutput(m, session.handle));
}

export async function flushAacSession(sessionId: string): Promise<string> {
  const session = sessions.get(sessionId);
  if (!session) return '';
  sessions.delete(sessionId);

  const m = await getWasmModule();
  try {
    const rc = m._ae_flush(session.handle);
    if (rc < 0) {
      throw new Error(`Falha ao finalizar áudio AAC-LC (erro FFmpeg ${rc}).`);
    }
    return bytesToBase64(drainOutput(m, session.handle));
  } finally {
    destroySession(m, session);
  }
}

export function closeAacSession(sessionId: string): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  sessions.delete(sessionId);
  if (wasmModulePromise) {
    wasmModulePromise
      .then((m) => destroySession(m, session))
      .catch(() => {});
  }
}
