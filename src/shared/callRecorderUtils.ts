import type { CallVideoQuality } from './types';

export interface VideoEncodingProfile {
  mode: 'eco' | 'standard';
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  keyframeIntervalSec: number;
  maxEncodeQueue: number;
}

export function resolveVideoEncodingProfile(
  quality: CallVideoQuality = 'auto',
  hardwareConcurrency = 4
): VideoEncodingProfile {
  const isEco = quality === 'eco' || (quality === 'auto' && hardwareConcurrency <= 4);
  if (isEco) {
    return {
      mode: 'eco',
      width: 640,
      height: 360,
      fps: 10,
      bitrate: 380_000,
      keyframeIntervalSec: 6,
      maxEncodeQueue: 1
    };
  }
  return {
    mode: 'standard',
    width: 960,
    height: 540,
    fps: 15,
    bitrate: 700_000,
    keyframeIntervalSec: 4,
    maxEncodeQueue: 2
  };
}

export function isPeerConnectionEnded(pc: {
  connectionState?: string;
  iceConnectionState?: string;
  signalingState?: string;
}): boolean {
  const cs = pc.connectionState;
  const ice = pc.iceConnectionState;
  const sig = pc.signalingState;
  return (
    cs === 'closed' ||
    cs === 'failed' ||
    cs === 'disconnected' ||
    ice === 'closed' ||
    ice === 'failed' ||
    ice === 'disconnected' ||
    sig === 'closed'
  );
}

export function computeCallActiveState(input: {
  anyConnectedPc: boolean;
  hasAnyTrack: boolean;
  hasRemoteLive: boolean;
  hasCallUi: boolean;
  hadPcInCall: boolean;
}): boolean {
  if (input.anyConnectedPc) {
    return input.hasAnyTrack || input.hasCallUi;
  }
  if (input.hadPcInCall) {
    // Firefox often leaves remote receiver tracks "live" after pc.close();
    // only keep the call active if visible call controls remain in the DOM.
    return input.hasCallUi;
  }
  return input.hasCallUi || input.hasRemoteLive;
}
