import { describe, expect, it } from 'vitest';
import {
  computeCallActiveState,
  isPeerConnectionEnded,
  resolveVideoEncodingProfile
} from '@shared/callRecorderUtils';

describe('callRecorderUtils', () => {
  it('selects eco 360p@10fps profile for Core i3 (<=8 threads), ultra_eco 288p@8fps and standard 540p@15fps', () => {
    const autoI3Dual = resolveVideoEncodingProfile('auto', 4);
    expect(autoI3Dual.mode).toBe('eco');
    expect(autoI3Dual.width).toBe(640);
    expect(autoI3Dual.height).toBe(360);
    expect(autoI3Dual.fps).toBe(10);
    expect(autoI3Dual.maxEncodeQueue).toBe(1);

    const autoI3Quad = resolveVideoEncodingProfile('auto', 8);
    expect(autoI3Quad.mode).toBe('eco');
    expect(autoI3Quad.width).toBe(640);
    expect(autoI3Quad.height).toBe(360);
    expect(autoI3Quad.fps).toBe(10);
    expect(autoI3Quad.bitrate).toBe(360_000);

    const autoDesktop = resolveVideoEncodingProfile('auto', 12);
    expect(autoDesktop.mode).toBe('standard');
    expect(autoDesktop.width).toBe(960);
    expect(autoDesktop.height).toBe(540);
    expect(autoDesktop.fps).toBe(15);

    const ultraEco = resolveVideoEncodingProfile('ultra_eco', 12);
    expect(ultraEco.mode).toBe('ultra_eco');
    expect(ultraEco.width).toBe(512);
    expect(ultraEco.height).toBe(288);
    expect(ultraEco.fps).toBe(8);
    expect(ultraEco.bitrate).toBe(240_000);
    expect(ultraEco.maxEncodeQueue).toBe(1);

    expect(resolveVideoEncodingProfile('eco', 12).mode).toBe('eco');
    expect(resolveVideoEncodingProfile('standard', 2).mode).toBe('standard');
  });

  it('detects ended peer connections across connectionState, iceConnectionState and signalingState', () => {
    expect(isPeerConnectionEnded({ connectionState: 'connected', iceConnectionState: 'connected', signalingState: 'stable' })).toBe(false);
    expect(isPeerConnectionEnded({ connectionState: 'closed' })).toBe(true);
    expect(isPeerConnectionEnded({ connectionState: 'failed' })).toBe(true);
    expect(isPeerConnectionEnded({ connectionState: 'disconnected' })).toBe(true);
    expect(isPeerConnectionEnded({ iceConnectionState: 'closed' })).toBe(true);
    expect(isPeerConnectionEnded({ iceConnectionState: 'failed' })).toBe(true);
    expect(isPeerConnectionEnded({ iceConnectionState: 'disconnected' })).toBe(true);
    expect(isPeerConnectionEnded({ signalingState: 'closed' })).toBe(true);
  });

  it('ends call in Firefox when pc closed even if remote track stays live', () => {
    // Exact Firefox bug scenario: pc.close() ran, remote track still reports live, no call controls in DOM
    expect(
      computeCallActiveState({
        anyConnectedPc: false,
        hasAnyTrack: true,
        hasRemoteLive: true,
        hasCallUi: false,
        hadPcInCall: true
      })
    ).toBe(false);

    // Still active while call UI controls remain visible
    expect(
      computeCallActiveState({
        anyConnectedPc: false,
        hasAnyTrack: true,
        hasRemoteLive: true,
        hasCallUi: true,
        hadPcInCall: true
      })
    ).toBe(true);

    // Active when PC is connected and tracks exist
    expect(
      computeCallActiveState({
        anyConnectedPc: true,
        hasAnyTrack: true,
        hasRemoteLive: false,
        hasCallUi: false,
        hadPcInCall: true
      })
    ).toBe(true);

    // Non-PC call detection still works via DOM call UI or remote live track
    expect(
      computeCallActiveState({
        anyConnectedPc: false,
        hasAnyTrack: true,
        hasRemoteLive: true,
        hasCallUi: false,
        hadPcInCall: false
      })
    ).toBe(true);
  });
});
