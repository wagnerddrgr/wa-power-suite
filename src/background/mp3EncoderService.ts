import mp3Encode, { type StreamEncoder } from '@audio/encode-mp3';
import { base64ToBytes, bytesToBase64, int16ToFloat32 } from '@shared/aacAdts';

interface Mp3Session {
  encoder: StreamEncoder;
  sampleRate: number;
  channels: number;
  lastUsedAt: number;
}

const sessions = new Map<string, Mp3Session>();
const SESSION_TTL_MS = 10 * 60 * 1000;

function freeSession(session: Mp3Session): void {
  try {
    session.encoder.free();
  } catch {
    // Ignore cleanup errors
  }
}

function pruneStaleSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastUsedAt > SESSION_TTL_MS) {
      freeSession(session);
      sessions.delete(id);
    }
  }
}

export async function initMp3Session(
  sampleRate: number,
  channels = 1,
  bitrateKbps = 96,
  totalFrames?: number
): Promise<{ sessionId: string; sampleRate: number; channels: number }> {
  const sr = Math.round(Number(sampleRate) || 48000);
  const ch = Math.max(1, Math.min(2, Math.round(Number(channels) || 1)));
  const kbps = Math.max(32, Math.min(320, Math.round(Number(bitrateKbps) || 96)));
  const frames =
    typeof totalFrames === 'number' && Number.isFinite(totalFrames) && totalFrames > 0
      ? Math.round(totalFrames)
      : undefined;

  pruneStaleSessions();

  const encoder = await mp3Encode({
    sampleRate: sr,
    channels: ch,
    bitrate: kbps,
    ...(frames ? { frames } : {})
  });

  const sessionId = `mp3-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  sessions.set(sessionId, {
    encoder,
    sampleRate: sr,
    channels: ch,
    lastUsedAt: Date.now()
  });

  return { sessionId, sampleRate: sr, channels: ch };
}

export async function encodeMp3Chunk(
  sessionId: string,
  pcmInt16Base64: string
): Promise<string> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('Sessão do encoder MP3 não encontrada.');
  session.lastUsedAt = Date.now();

  const rawBytes = base64ToBytes(pcmInt16Base64);
  if (rawBytes.byteLength < 2) return '';

  const aligned = new Int16Array(
    rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + (rawBytes.byteLength & ~1))
  );
  const f32 = int16ToFloat32(aligned);
  if (f32.length === 0) return '';

  const channelData = session.channels === 2 ? [f32, f32] : [f32];
  const encoded = session.encoder.encode(channelData);
  return encoded.byteLength > 0 ? bytesToBase64(encoded) : '';
}

export async function flushMp3Session(
  sessionId: string
): Promise<{ mp3Base64: string; headBase64: string }> {
  const session = sessions.get(sessionId);
  if (!session) return { mp3Base64: '', headBase64: '' };
  sessions.delete(sessionId);

  try {
    const tail = session.encoder.flush();
    const head = session.encoder.head?.() ?? null;
    return {
      mp3Base64: tail.byteLength > 0 ? bytesToBase64(tail) : '',
      headBase64: head && head.byteLength > 0 ? bytesToBase64(head) : ''
    };
  } finally {
    freeSession(session);
  }
}

export function closeMp3Session(sessionId: string): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  sessions.delete(sessionId);
  freeSession(session);
}
