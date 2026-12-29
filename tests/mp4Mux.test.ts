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
});
