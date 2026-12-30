import { describe, expect, it } from 'vitest';
import { ensureMp4FastStart, pickCallRecordingExtension } from '@shared/mp4FastStart';

function makeBox(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.byteLength, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function makeStco(offsets: number[]): Uint8Array {
  const payload = new Uint8Array(8 + offsets.length * 4);
  const view = new DataView(payload.buffer);
  view.setUint32(4, offsets.length, false);
  offsets.forEach((off, idx) => view.setUint32(8 + idx * 4, off, false));
  return makeBox('stco', payload);
}

function makeCo64(offsets: bigint[]): Uint8Array {
  const payload = new Uint8Array(8 + offsets.length * 8);
  const view = new DataView(payload.buffer);
  view.setUint32(4, offsets.length, false);
  offsets.forEach((off, idx) => view.setBigUint64(8 + idx * 8, off, false));
  return makeBox('co64', payload);
}

function readBoxTypeAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset + 4],
    bytes[offset + 5],
    bytes[offset + 6],
    bytes[offset + 7]
  );
}

describe('mp4FastStart', () => {
  it('moves moov before mdat and shifts both stco and co64 chunk offsets', () => {
    const ftyp = makeBox('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 1]));
    const mdat = makeBox('mdat', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

    const origStcoOffset = ftyp.byteLength + 8;
    const origCo64Offset = BigInt(ftyp.byteLength + 12);
    const stbl = makeBox('stbl', concatBytes([makeStco([origStcoOffset]), makeCo64([origCo64Offset])]));
    const minf = makeBox('minf', stbl);
    const mdia = makeBox('mdia', minf);
    const trak = makeBox('trak', mdia);
    const moov = makeBox('moov', trak);

    const input = concatBytes([ftyp, mdat, moov]);
    expect(readBoxTypeAt(input, ftyp.byteLength)).toBe('mdat');

    const fast = ensureMp4FastStart(input);
    expect(fast.byteLength).toBe(input.byteLength);
    expect(readBoxTypeAt(fast, 0)).toBe('ftyp');
    expect(readBoxTypeAt(fast, ftyp.byteLength)).toBe('moov');
    expect(readBoxTypeAt(fast, ftyp.byteLength + moov.byteLength)).toBe('mdat');

    // Locate patched stco and co64 values
    const view = new DataView(fast.buffer, fast.byteOffset, fast.byteLength);
    const stcoPos = ftyp.byteLength + 8 + 8 + 8 + 8 + 8; // moov + trak + mdia + minf + stbl headers
    expect(readBoxTypeAt(fast, stcoPos)).toBe('stco');
    expect(view.getUint32(stcoPos + 16, false)).toBe(origStcoOffset + moov.byteLength);

    const co64Pos = stcoPos + 20;
    expect(readBoxTypeAt(fast, co64Pos)).toBe('co64');
    expect(view.getBigUint64(co64Pos + 16, false)).toBe(origCo64Offset + BigInt(moov.byteLength));
  });

  it('leaves already-faststart and fragmented MP4 untouched', () => {
    const ftyp = makeBox('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d]));
    const moov = makeBox('moov', makeStco([20]));
    const moof = makeBox('moof', new Uint8Array([1, 2, 3, 4]));
    const mdat = makeBox('mdat', new Uint8Array([5, 6, 7, 8]));

    const alreadyFast = concatBytes([ftyp, moov, mdat]);
    expect(ensureMp4FastStart(alreadyFast)).toBe(alreadyFast);

    const fragmented = concatBytes([ftyp, mdat, moof, moov]);
    expect(ensureMp4FastStart(fragmented)).toBe(fragmented);
  });

  it('picks WhatsApp-compatible file extensions', () => {
    expect(pickCallRecordingExtension('video/mp4;codecs=avc1,mp4a.40.2', 'video')).toBe('mp4');
    expect(pickCallRecordingExtension('audio/mpeg', 'audio')).toBe('mp3');
    expect(pickCallRecordingExtension('audio/mp3', 'audio')).toBe('mp3');
    expect(pickCallRecordingExtension('audio/mp4;codecs=mp4a.40.2', 'audio')).toBe('m4a');
    expect(pickCallRecordingExtension('audio/ogg;codecs=opus', 'audio')).toBe('ogg');
    expect(pickCallRecordingExtension('video/webm;codecs=vp8,opus', 'video')).toBe('webm');
    expect(pickCallRecordingExtension('audio/webm', 'audio')).toBe('webm');
  });
});
