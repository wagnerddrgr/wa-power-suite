import { describe, expect, it } from 'vitest';
import {
  computeCallActiveState,
  isPeerConnectionEnded,
  resolveVideoEncodingProfile
} from '@shared/callRecorderUtils';

describe('callRecorderUtils', () => {
  it('selects eco 360p@10fps profile for Core i3 (<=4 threads) and explicit eco mode', () => {
    const autoI3 = resolveVideoEncodingProfile('auto', 4);
    expect(autoI3.mode).toBe('eco');
    expect(autoI3.width).toBe(640);
    expect(autoI3.height).toBe(360);
    expect(autoI3.fps).toBe(10);
    expect(autoI3.maxEncodeQueue).toBe(1);

    const autoI7 = resolveVideoEncodingProfile('auto', 8);
    expect(autoI7.mode).toBe('standard');
    expect(autoI7.width).toBe(960);
    expect(autoI7.height).toBe(540);
    expect(autoI7.fps).toBe(15);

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
