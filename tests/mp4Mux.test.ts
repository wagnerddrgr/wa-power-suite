import aacEncode from '@audio/encode-aac';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  buildAacAudioSpecificConfig,
  bytesToBase64,
  float32ToInt16,
  parseAdtsFrames
} from '@shared/aacAdts';
import {
  encodeAacChunk,
  flushAacSession,
  initAacSession
} from '../src/background/aacEncoderService';
import {
  encodeMp3Chunk,
  flushMp3Session,
  initMp3Session
} from '../src/background/mp3EncoderService';

function readTopLevelBoxTypes(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const types: string[] = [];
  let offset = 0;
  while (offset + 8 <= bytes.byteLength) {
    const size = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    types.push(type);
    if (size < 8) break;
    offset += size;
  }
  return types;
}

describe('aacAdts + mp4-muxer end-to-end', () => {
  it('builds exact ISO/IEC 14496-3 AudioSpecificConfig bytes for AAC-LC', () => {
    expect(Array.from(buildAacAudioSpecificConfig(48000, 1))).toEqual([0x11, 0x88]);
    expect(Array.from(buildAacAudioSpecificConfig(48000, 2))).toEqual([0x11, 0x90]);
    expect(Array.from(buildAacAudioSpecificConfig(44100, 2))).toEqual([0x12, 0x10]);
  });

  it('encodes real PCM to AAC-LC via FFmpeg WASM and muxes a non-fragmented FastStart MP4', async () => {
    const sampleRate = 48000;
    const channels = 1;
    const pcm = new Float32Array(sampleRate); // 1 second of 440 Hz sine wave
    for (let i = 0; i < pcm.length; i++) {
      pcm[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const enc = await aacEncode({ sampleRate, channels, bitrate: 128, profile: 'lc' });
    const part1 = await enc.encode([pcm]);
    const part2 = await enc.flush();
    const combinedAdts = new Uint8Array(part1.byteLength + part2.byteLength);
    combinedAdts.set(part1, 0);
    combinedAdts.set(part2, part1.byteLength);

    const frames = parseAdtsFrames(combinedAdts);
    expect(frames.length).toBeGreaterThan(40);

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
      audio: { codec: 'aac', sampleRate, numberOfChannels: channels }
    });

    const frameDurationUs = Math.round((1024 / sampleRate) * 1_000_000);
    const asc = buildAacAudioSpecificConfig(sampleRate, channels);
    frames.forEach((frame, idx) => {
      muxer.addAudioChunkRaw(
        frame,
        'key',
        Math.round(((idx * 1024) / sampleRate) * 1_000_000),
        frameDurationUs,
        idx === 0
          ? {
              decoderConfig: {
                codec: 'mp4a.40.2',
                sampleRate,
                numberOfChannels: channels,
                description: asc
              }
            }
          : undefined
      );
    });
    muxer.finalize();

    const mp4 = new Uint8Array(muxer.target.buffer);
    const boxTypes = readTopLevelBoxTypes(mp4);
    expect(boxTypes[0]).toBe('ftyp');
    expect(boxTypes).toContain('moov');
    expect(boxTypes).toContain('mdat');
    expect(boxTypes.indexOf('moov')).toBeLessThan(boxTypes.indexOf('mdat'));
    expect(boxTypes).not.toContain('moof');

    // Confirm mp4a codec atom is present in the output container
    const ascii = new TextDecoder('latin1').decode(mp4);
    expect(ascii).toContain('mp4a');
  });

  it('encodes PCM via background aacEncoderService (static WASM import) into valid non-fragmented MP4', async () => {
    const sampleRate = 48000;
    const pcmF32 = new Float32Array(sampleRate);
    for (let i = 0; i < pcmF32.length; i++) {
      pcmF32[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    const pcmI16 = float32ToInt16(pcmF32);
    const pcmBase64 = bytesToBase64(new Uint8Array(pcmI16.buffer));

    const { sessionId } = await initAacSession(sampleRate, 1, 96);
    const adts1 = base64ToBytes(await encodeAacChunk(sessionId, pcmBase64));
    const adts2 = base64ToBytes(await flushAacSession(sessionId));

    const combined = new Uint8Array(adts1.byteLength + adts2.byteLength);
    combined.set(adts1, 0);
    combined.set(adts2, adts1.byteLength);
    const frames = parseAdtsFrames(combined);
    expect(frames.length).toBeGreaterThan(40);

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
      audio: { codec: 'aac', sampleRate, numberOfChannels: 1 }
    });
    const durUs = Math.round((1024 / sampleRate) * 1_000_000);
    const asc = buildAacAudioSpecificConfig(sampleRate, 1);
    frames.forEach((frame, idx) => {
      muxer.addAudioChunkRaw(
        frame,
        'key',
        Math.round(((idx * 1024) / sampleRate) * 1_000_000),
        durUs,
        idx === 0
          ? {
              decoderConfig: {
                codec: 'mp4a.40.2',
                sampleRate,
                numberOfChannels: 1,
                description: asc
              }
            }
          : undefined
      );
    });
    muxer.finalize();

    const mp4 = new Uint8Array(muxer.target.buffer);
    const boxes = readTopLevelBoxTypes(mp4);
    expect(boxes[0]).toBe('ftyp');
    expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
    expect(boxes).not.toContain('moof');
  });

  it('encodes multi-slice PCM via background mp3EncoderService into valid MP3 with LAME Info/Xing header', async () => {
    const sampleRate = 48000;
    const totalSamples = sampleRate * 2; // 2 seconds
    const pcmF32 = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      pcmF32[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    const pcmI16 = float32ToInt16(pcmF32);
    const mid = sampleRate;
    const slice1 = pcmI16.subarray(0, mid);
    const slice2 = pcmI16.subarray(mid);

    const { sessionId } = await initMp3Session(sampleRate, 1, 96, totalSamples);
    const b1 = await encodeMp3Chunk(
      sessionId,
      bytesToBase64(new Uint8Array(slice1.buffer, slice1.byteOffset, slice1.byteLength))
    );
    const b2 = await encodeMp3Chunk(
      sessionId,
      bytesToBase64(new Uint8Array(slice2.buffer, slice2.byteOffset, slice2.byteLength))
    );
    const flushed = await flushMp3Session(sessionId);

    const parts: Uint8Array[] = [];
    if (b1) parts.push(base64ToBytes(b1));
    if (b2) parts.push(base64ToBytes(b2));
    if (flushed.mp3Base64) parts.push(base64ToBytes(flushed.mp3Base64));

    const totalLen = parts.reduce((sum, p) => sum + p.byteLength, 0);
    const mp3 = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of parts) {
      mp3.set(p, pos);
      pos += p.byteLength;
    }

    if (flushed.headBase64) {
      const head = base64ToBytes(flushed.headBase64);
      expect(head.byteLength).toBeGreaterThan(0);
      expect(head.byteLength).toBeLessThanOrEqual(mp3.byteLength);
      mp3.set(head, 0);
    }

    expect(mp3.byteLength).toBeGreaterThan(1000);
    const hasMpegSync = mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
    const hasId3 = mp3[0] === 0x49 && mp3[1] === 0x44 && mp3[2] === 0x33;
    expect(hasMpegSync || hasId3).toBe(true);

    const headerAscii = new TextDecoder('latin1').decode(mp3.subarray(0, Math.min(mp3.byteLength, 512)));
    expect(headerAscii.includes('Info') || headerAscii.includes('Xing')).toBe(true);
  });
});
