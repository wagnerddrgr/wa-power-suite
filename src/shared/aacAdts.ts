const MPEG4_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350
];

/**
 * Builds the 2-byte ISO/IEC 14496-3 AudioSpecificConfig for AAC-LC (objectType = 2).
 * Example outputs:
 * - 48000 Hz, 1 ch -> [0x11, 0x88]
 * - 48000 Hz, 2 ch -> [0x11, 0x90]
 * - 44100 Hz, 2 ch -> [0x12, 0x10]
 */
export function buildAacAudioSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  const objectType = 2; // AAC-LC
  let freqIndex = MPEG4_SAMPLE_RATES.indexOf(sampleRate);
  if (freqIndex === -1) {
    // Fallback to nearest supported MPEG-4 frequency index
    let bestIdx = 3; // 48000 Hz
    let bestDiff = Infinity;
    for (let i = 0; i < MPEG4_SAMPLE_RATES.length; i++) {
      const diff = Math.abs(MPEG4_SAMPLE_RATES[i] - sampleRate);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    freqIndex = bestIdx;
  }
  const chConfig = Math.max(1, Math.min(7, channels | 0));
  const byte0 = ((objectType & 0x1f) << 3) | ((freqIndex & 0x0e) >> 1);
  const byte1 = ((freqIndex & 0x01) << 7) | ((chConfig & 0x0f) << 3);
  return new Uint8Array([byte0, byte1]);
}

/**
 * Extracts raw AAC Access Units (without ADTS headers) from an ADTS byte stream.
 */
export function parseAdtsFrames(adtsBytes: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let i = 0;
  const len = adtsBytes.byteLength;

  while (i + 7 <= len) {
    // ADTS syncword: 12 bits of 1s (0xFF, 0xFx)
    if (adtsBytes[i] !== 0xff || (adtsBytes[i + 1] & 0xf0) !== 0xf0) {
      i += 1;
      continue;
    }

    const protectionAbsent = adtsBytes[i + 1] & 0x01;
    const headerLen = protectionAbsent ? 7 : 9;
    const frameLen =
      ((adtsBytes[i + 3] & 0x03) << 11) |
      (adtsBytes[i + 4] << 3) |
      ((adtsBytes[i + 5] & 0xe0) >> 5);

    if (frameLen < headerLen || i + frameLen > len) {
      break;
    }

    frames.push(adtsBytes.slice(i + headerLen, i + frameLen));
    i += frameLen;
  }

  return frames;
}

export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

export function int16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    out[i] = v < 0 ? v / 32768 : v / 32767;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
