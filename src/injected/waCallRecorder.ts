import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  base64ToBytes,
  buildAacAudioSpecificConfig,
  bytesToBase64,
  float32ToInt16,
  parseAdtsFrames
} from '@shared/aacAdts';
import {
  computeCallActiveState,
  isPeerConnectionEnded,
  resolveVideoEncodingProfile,
  type VideoEncodingProfile
} from '@shared/callRecorderUtils';
import { ensureMp4FastStart, pickCallRecordingExtension } from '@shared/mp4FastStart';
import type {
  CallEncodingProgressPayload,
  CallRecordingSettings,
  CallStatePayload
} from '@shared/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type EmitFn = (event: string, payload: unknown) => void;

const MAX_VAULT_BYTES = 40 * 1024 * 1024; // 40 MB max stored in IndexedDB; download still happens for larger files
const END_CALL_DEBOUNCE_MS = 1800;
const AUDIO_BITRATE = 96_000;
const OPUS_CAPTURE_BITRATE = 64_000;
const PCM_SLICE_SECONDS = 2;
const STATE_EMIT_MIN_INTERVAL_MS = 900;
const IS_FIREFOX =
  typeof navigator !== 'undefined' && /Firefox\//i.test(navigator.userAgent);

let emitRef: EmitFn | null = null;
let installed = false;
let pollTimer: number | null = null;
let endCallTimer: number | null = null;
let lastStateEmitAt = 0;
let lastEmittedStateSig = '';

let config: CallRecordingSettings = {
  enabled: true,
  autoRecord: false,
  recordVideo: true,
  autoDownloadOnEnd: true,
  videoQuality: 'auto'
};

const activePcs = new Set<RTCPeerConnection>();
const pcTracksMap = new WeakMap<RTCPeerConnection, Set<MediaStreamTrack>>();
const localAudioTracks = new Set<MediaStreamTrack>();
const remoteAudioTracks = new Set<MediaStreamTrack>();
const webAudioTapTracks = new Set<MediaStreamTrack>();
const localVideoTracks = new Set<MediaStreamTrack>();
const remoteVideoTracks = new Set<MediaStreamTrack>();
const pendingUnmuteTracks = new WeakSet<MediaStreamTrack>();
const waCtxTapMap = new WeakMap<BaseAudioContext, MediaStreamAudioDestinationNode>();
const tappedOutputNodes = new WeakSet<AudioNode>();
const waRoutedTrackIds = new Set<string>();

let callActive = false;
let callStartedAt: number | undefined;
let autoRecordAttemptedForCall = false;
let hadPcInCurrentCall = false;

interface ActiveAudioMix {
  audioCtx: AudioContext;
  dest: MediaStreamAudioDestinationNode;
  connectedTrackIds: Set<string>;
  sinks: HTMLAudioElement[];
  nodes: AudioNode[];
  keepAliveSource: ConstantSourceNode | null;
}

interface EncodedChunkEntry {
  data: Uint8Array;
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  meta?: EncodedVideoChunkMetadata | EncodedAudioChunkMetadata;
}

interface WebCodecsSession {
  active: boolean;
  stopping: boolean;
  willRecordVideo: boolean;
  hasVideo: boolean;
  videoWidth: number;
  videoHeight: number;
  videoFps: number;
  sampleRate: number;
  startPerfMs: number;
  videoEncoder: VideoEncoder | null;
  videoTimer: number | null;
  lastVideoTsUs: number;
  frameIdx: number;
  videoChunks: EncodedChunkEntry[];
  videoBytes: number;
  audioRecorder: MediaRecorder | null;
  audioOpusChunks: Blob[];
  audioOpusMime: string;
  audioBytes: number;
  pcmChunks: Int16Array[];
  pcmSamples: number;
  audioReaderCancel: (() => void) | null;
  canvasCleanup: (() => void) | null;
  audioCleanup: (() => void) | null;
}

let mediaRecorder: MediaRecorder | null = null;
let webCodecsSession: WebCodecsSession | null = null;
let activeAudioMix: ActiveAudioMix | null = null;
let recordedChunks: Blob[] = [];
let recordedBytes = 0;
let recordingStartedAt: number | undefined;
let recordingKind: 'audio' | 'video' = 'audio';
let recordingMime = 'video/mp4';
let recordingContactName = 'Chamada WhatsApp';
let cleanupResources: Array<() => void> = [];

function isRecordingActive(): boolean {
  return Boolean(
    (webCodecsSession && webCodecsSession.active) ||
      (mediaRecorder && mediaRecorder.state === 'recording')
  );
}

// Relay RPC for background WASM encoders (AAC-LC / MP3) to bypass WhatsApp Web CSP
function callBgEncoder<T = Record<string, unknown>>(
  payload: Record<string, unknown>,
  timeoutMs = 30_000
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = `enc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMsg);
      reject(new Error('Timeout no encoder de áudio em segundo plano.'));
    }, timeoutMs);
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== window) return;
      const d = ev.data;
      if (!d || d.source !== '__WAP_AAC_RES__' || d.id !== id) return;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      if (d.ok) {
        resolve(d as T);
      } else {
        reject(new Error(String(d.error || 'Erro no encoder de áudio.')));
      }
    };
    window.addEventListener('message', onMsg);
    window.postMessage({ source: '__WAP_AAC_REQ__', id, payload }, '*');
  });
}

function emitEncodingProgress(payload: CallEncodingProgressPayload): void {
  emitRef?.('call:encoding_progress', payload);
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function getCallContactName(): string {
  const fromDialog = document
    .querySelector('[role="dialog"] header span[dir="auto"], [data-testid="call-contact-name"]')
    ?.textContent?.trim();
  if (fromDialog) return fromDialog;
  const fromHeader = document
    .querySelector('#main header span[dir="auto"], #main header span[title]')
    ?.textContent?.trim();
  return fromHeader || 'Chamada WhatsApp';
}

function liveTracks(set: Set<MediaStreamTrack>): MediaStreamTrack[] {
  const alive: MediaStreamTrack[] = [];
  for (const t of Array.from(set)) {
    if (t.readyState === 'live') {
      alive.push(t);
    } else {
      set.delete(t);
    }
  }
  alive.sort((a, b) => {
    const scoreA = !a.muted && a.enabled ? 0 : 1;
    const scoreB = !b.muted && b.enabled ? 0 : 1;
    return scoreA - scoreB;
  });
  return alive;
}

function activeUnmutedTracks(set: Set<MediaStreamTrack>): MediaStreamTrack[] {
  return liveTracks(set).filter((t) => !t.muted);
}

function detectCallUiInDom(): boolean {
  const selectors = [
    '[data-icon="end-call"]',
    '[data-icon="call-end"]',
    '[data-icon="ic-call-end"]',
    '[data-icon="phone-off"]',
    'button[aria-label*="Encerrar" i]',
    'button[aria-label*="Desligar" i]',
    'button[aria-label*="End call" i]',
    'button[aria-label*="Leave call" i]',
    '[data-testid*="call-controls"]',
    '[data-testid*="active-call"]'
  ];
  for (const sel of selectors) {
    const nodes = document.querySelectorAll(sel);
    for (const node of nodes) {
      const el = node as HTMLElement;
      if (el.closest('#main header')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return true;
      }
    }
  }
  return false;
}

function isLocalVideoElement(el: HTMLVideoElement): boolean {
  if (!(el.srcObject instanceof MediaStream)) return false;
  const localIds = new Set(liveTracks(localVideoTracks).map((t) => t.id));
  if (localIds.size === 0) return false;
  return el.srcObject.getVideoTracks().some((t) => localIds.has(t.id));
}

function findLiveCallVisualSources(allowCanvasScan: boolean): {
  remote: HTMLVideoElement | HTMLCanvasElement | null;
  local: HTMLVideoElement | null;
} {
  const visibleVideos: Array<{ el: HTMLVideoElement; area: number; isLocal: boolean }> = [];

  for (const node of document.querySelectorAll('video')) {
    const el = node as HTMLVideoElement;
    if (el.dataset.wapInternal === '1') continue;
    if (el.closest('#main [data-id]')) continue;
    if (el.readyState < 2 || el.videoWidth <= 0 || el.videoHeight <= 0) continue;
    if (!(el.srcObject instanceof MediaStream)) continue;
    if (!el.srcObject.getVideoTracks().some((t) => t.readyState === 'live')) continue;

    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height || el.videoWidth * el.videoHeight * 0.01;
    visibleVideos.push({
      el,
      area,
      isLocal: isLocalVideoElement(el)
    });
  }

  let localEl: HTMLVideoElement | null = null;
  let remoteEl: HTMLVideoElement | HTMLCanvasElement | null = null;

  const explicitLocals = visibleVideos.filter((v) => v.isLocal);
  const explicitRemotes = visibleVideos
    .filter((v) => !v.isLocal)
    .sort((a, b) => b.area - a.area);

  if (explicitLocals.length > 0) {
    localEl = explicitLocals.sort((a, b) => b.area - a.area)[0].el;
  }
  if (explicitRemotes.length > 0) {
    remoteEl = explicitRemotes[0].el;
  }

  if (!remoteEl && visibleVideos.length >= 2) {
    const sorted = [...visibleVideos].sort((a, b) => b.area - a.area);
    remoteEl = sorted[0].el;
    localEl = sorted[sorted.length - 1].el;
  }

  // Catch WhatsApp Web WebCodecs/WASM remote video rendered onto a <canvas>
  // ONLY when WebRTC already confirmed an active video track
  if (allowCanvasScan && !remoteEl) {
    let bestCanvas: HTMLCanvasElement | null = null;
    let bestCanvasArea = 0;
    for (const node of document.querySelectorAll('canvas')) {
      const c = node as HTMLCanvasElement;
      if (c.dataset.wapInternal === '1') continue;
      if (c.closest('#main [data-id]')) continue;
      if (c.width < 200 || c.height < 150) continue;
      const rect = c.getBoundingClientRect();
      if (rect.width < 200 || rect.height < 150) continue;
      const area = rect.width * rect.height;
      if (area > bestCanvasArea) {
        bestCanvasArea = area;
        bestCanvas = c;
      }
    }
    if (bestCanvas) remoteEl = bestCanvas;
  }

  return { remote: remoteEl, local: localEl };
}

function hasAnyVideo(): boolean {
  if (
    liveTracks(remoteVideoTracks).length > 0 ||
    activeUnmutedTracks(localVideoTracks).length > 0
  ) {
    return true;
  }
  const domSources = findLiveCallVisualSources(false);
  return Boolean(domSources.remote || domSources.local);
}

export function getCallState(): CallStatePayload {
  const recording = isRecordingActive();
  const hasRemoteAudio =
    liveTracks(remoteAudioTracks).length > 0 || liveTracks(webAudioTapTracks).length > 0;
  return {
    active: callActive,
    recording,
    hasVideo: hasAnyVideo(),
    hasRemoteAudio,
    startedAt: callStartedAt,
    recordingStartedAt,
    recordedBytes: recording ? recordedBytes : undefined,
    contactName: callActive || recording ? recordingContactName || getCallContactName() : undefined
  };
}

function emitState(force = false): void {
  const payload = getCallState();
  const sig = `${payload.active}|${payload.recording}|${payload.hasVideo}|${Boolean(payload.hasRemoteAudio)}|${payload.startedAt ?? 0}|${payload.recordingStartedAt ?? 0}|${payload.recordedBytes ?? 0}|${payload.contactName ?? ''}`;
  if (!force && sig === lastEmittedStateSig) return;
  lastEmittedStateSig = sig;
  lastStateEmitAt = performance.now();
  emitRef?.('call:state', payload);
}

function emitStateThrottled(): void {
  if (performance.now() - lastStateEmitAt >= STATE_EMIT_MIN_INTERVAL_MS) {
    emitState();
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function pickRecorderMime(wantVideo: boolean): string {
  const candidates = wantVideo
    ? [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1.4d401f,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm'
      ]
    : [
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/webm;codecs=opus',
        'audio/webm'
      ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return wantVideo ? 'video/webm' : 'audio/webm';
}

function trackSetFor(isRemote: boolean, kind: string): Set<MediaStreamTrack> | null {
  if (kind === 'audio') return isRemote ? remoteAudioTracks : localAudioTracks;
  if (kind === 'video') return isRemote ? remoteVideoTracks : localVideoTracks;
  return null;
}

function pickOpusAudioRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/ogg'
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore
    }
  }
  return null;
}

function createPlaybackAudioContext(): AudioContext {
  try {
    return new AudioContext({ latencyHint: 'playback' });
  } catch {
    return new AudioContext();
  }
}

async function decodeAudioBlobToMonoInt16(
  blob: Blob
): Promise<{ pcm: Int16Array; sampleRate: number }> {
  const ab = await blob.arrayBuffer();
  const ctx = createPlaybackAudioContext();
  (ctx as any).__wapInternal = true;
  try {
    const decoded = await ctx.decodeAudioData(ab);
    const nFrames = decoded.length;
    const nCh = Math.max(1, decoded.numberOfChannels || 1);
    let mono: Float32Array;
    if (nCh === 1) {
      mono = decoded.getChannelData(0);
    } else {
      mono = new Float32Array(nFrames);
      for (let c = 0; c < nCh; c++) {
        const ch = decoded.getChannelData(c);
        for (let i = 0; i < nFrames; i++) {
          mono[i] += ch[i];
        }
      }
      for (let i = 0; i < nFrames; i++) {
        mono[i] /= nCh;
      }
    }
    return { pcm: float32ToInt16(mono), sampleRate: decoded.sampleRate };
  } finally {
    ctx.close().catch(() => {});
  }
}

function stopMediaRecorderAsync(rec: MediaRecorder, timeoutMs = 2500): Promise<void> {
  if (rec.state === 'inactive') return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const prevOnStop = rec.onstop;
    rec.onstop = function (ev) {
      window.clearTimeout(timer);
      if (typeof prevOnStop === 'function') {
        try {
          prevOnStop.call(rec, ev);
        } catch {
          // Ignore
        }
      }
      finish();
    };
    try {
      rec.requestData();
    } catch {
      // Ignore
    }
    try {
      rec.stop();
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });
}

function connectTrackToActiveMix(track: MediaStreamTrack, isRemote: boolean): void {
  if (!activeAudioMix || track.kind !== 'audio' || track.readyState !== 'live') return;
  if (activeAudioMix.connectedTrackIds.has(track.id)) return;
  if (activeAudioMix.audioCtx.state !== 'running') return;

  try {
    // Share ONE MediaStream instance between the hidden <audio> sink and createMediaStreamSource
    // (Chromium bug 933677 workaround — skipped on Firefox to avoid extra audio sinks)
    const ms = new MediaStream([track]);
    const isTapTrack = webAudioTapTracks.has(track);
    if (isRemote && !isTapTrack && !IS_FIREFOX) {
      const sink = document.createElement('audio');
      sink.muted = true;
      sink.autoplay = true;
      sink.dataset.wapInternal = '1';
      sink.srcObject = ms;
      sink.play().catch(() => {});
      activeAudioMix.sinks.push(sink);
    }
    const node = activeAudioMix.audioCtx.createMediaStreamSource(ms);
    node.connect(activeAudioMix.dest);
    activeAudioMix.nodes.push(node);
    activeAudioMix.connectedTrackIds.add(track.id);
  } catch {
    // Ignore single broken track
  }
}

function registerWebAudioTapTrack(track: MediaStreamTrack | null | undefined): void {
  if (!track || track.kind !== 'audio' || track.readyState !== 'live') return;
  if (!webAudioTapTracks.has(track)) {
    webAudioTapTracks.add(track);
    track.addEventListener(
      'ended',
      () => {
        webAudioTapTracks.delete(track);
      },
      { once: true }
    );
  }
  if (activeAudioMix) {
    connectTrackToActiveMix(track, true);
  }
  if (isRecordingActive()) {
    emitState();
  }
}

function extractMonoFloat32(audioData: AudioData): Float32Array {
  const nFrames = audioData.numberOfFrames;
  const f32 = new Float32Array(nFrames);
  try {
    audioData.copyTo(f32, { planeIndex: 0, format: 'f32-planar' });
    return f32;
  } catch {
    // Fallback for interleaved or integer AudioData formats
  }
  const nCh = Math.max(1, audioData.numberOfChannels || 1);
  try {
    const interleaved = new Float32Array(nFrames * nCh);
    audioData.copyTo(interleaved, { planeIndex: 0, format: 'f32' });
    for (let i = 0; i < nFrames; i++) {
      f32[i] = interleaved[i * nCh];
    }
    return f32;
  } catch {
    const s16 = new Int16Array(nFrames * nCh);
    try {
      audioData.copyTo(s16, { planeIndex: 0, format: 's16-planar' });
      for (let i = 0; i < nFrames; i++) {
        f32[i] = s16[i] < 0 ? s16[i] / 32768 : s16[i] / 32767;
      }
    } catch {
      audioData.copyTo(s16, { planeIndex: 0, format: 's16' });
      for (let i = 0; i < nFrames; i++) {
        const v = s16[i * nCh];
        f32[i] = v < 0 ? v / 32768 : v / 32767;
      }
    }
    return f32;
  }
}

function registerTrack(
  track: MediaStreamTrack | null | undefined,
  isRemote: boolean,
  allowMuted = false
): void {
  if (!track || track.readyState !== 'live') return;
  const set = trackSetFor(isRemote, track.kind);
  if (!set) return;

  const keepEvenIfMuted = allowMuted || (isRemote && track.kind === 'video');

  if (track.muted && !keepEvenIfMuted) {
    if (!pendingUnmuteTracks.has(track)) {
      pendingUnmuteTracks.add(track);
      track.addEventListener(
        'unmute',
        () => {
          pendingUnmuteTracks.delete(track);
          registerTrack(track, isRemote, true);
        },
        { once: true }
      );
    }
    return;
  }

  const isNew = !set.has(track);
  if (isNew) {
    set.add(track);
    track.addEventListener(
      'ended',
      () => {
        set.delete(track);
        recomputeCallActivity();
      },
      { once: true }
    );
  }

  if (track.kind === 'audio') {
    const skipDuplicate =
      isRemote && waRoutedTrackIds.has(track.id) && liveTracks(webAudioTapTracks).length > 0;
    if (!skipDuplicate) {
      connectTrackToActiveMix(track, isRemote);
    }
  }

  if (isNew) {
    recomputeCallActivity();
  }
}

function trackPcOwnership(pc: RTCPeerConnection, track: MediaStreamTrack | null | undefined): void {
  if (!track) return;
  let set = pcTracksMap.get(pc);
  if (!set) {
    set = new Set<MediaStreamTrack>();
    pcTracksMap.set(pc, set);
  }
  set.add(track);
}

function purgePeerConnection(pc: RTCPeerConnection): void {
  activePcs.delete(pc);
  const owned = new Set<MediaStreamTrack>();
  const mapped = pcTracksMap.get(pc);
  if (mapped) {
    for (const t of mapped) owned.add(t);
    pcTracksMap.delete(pc);
  }
  try {
    for (const r of pc.getReceivers?.() || []) {
      if (r.track) owned.add(r.track);
    }
    for (const s of pc.getSenders?.() || []) {
      if (s.track) owned.add(s.track);
    }
  } catch {
    // Ignore closed/invalid peer connection
  }
  for (const t of owned) {
    remoteAudioTracks.delete(t);
    remoteVideoTracks.delete(t);
    localAudioTracks.delete(t);
    localVideoTracks.delete(t);
  }
}

function scanPeerConnectionTracks(pc: RTCPeerConnection): void {
  if (isPeerConnectionEnded(pc)) {
    purgePeerConnection(pc);
    return;
  }
  try {
    for (const r of pc.getReceivers?.() || []) {
      if (r.track) {
        trackPcOwnership(pc, r.track);
        registerTrack(r.track, true, true);
      }
    }
    for (const s of pc.getSenders?.() || []) {
      if (s.track) {
        trackPcOwnership(pc, s.track);
        registerTrack(s.track, false, false);
      }
    }
  } catch {
    // Ignore closed/invalid peer connection
  }
}

function scanDomMediaTracks(): void {
  const els = document.querySelectorAll('video, audio');
  for (const node of els) {
    const el = node as HTMLMediaElement;
    if (el.dataset.wapInternal === '1') continue;
    if (el.paused || el.ended) continue;
    if (el.srcObject instanceof MediaStream) {
      for (const t of el.srcObject.getTracks()) {
        const isAlreadyLocal = localAudioTracks.has(t) || localVideoTracks.has(t);
        if (!isAlreadyLocal) {
          registerTrack(t, true, true);
        }
      }
    }
  }
}

function hasAnyLiveUnmutedTrack(): boolean {
  return (
    activeUnmutedTracks(remoteAudioTracks).length > 0 ||
    activeUnmutedTracks(localAudioTracks).length > 0 ||
    activeUnmutedTracks(remoteVideoTracks).length > 0 ||
    activeUnmutedTracks(localVideoTracks).length > 0
  );
}

function maybeAutoStartRecording(): void {
  if (!callActive || !config.enabled || !config.autoRecord || autoRecordAttemptedForCall) return;
  if (isRecordingActive()) return;
  if (!hasAnyLiveUnmutedTrack()) return;

  autoRecordAttemptedForCall = true;
  window.setTimeout(() => {
    if (callActive && !isRecordingActive()) {
      startCallRecording({ recordVideo: config.recordVideo }).catch((err) => {
        autoRecordAttemptedForCall = false;
        emitRef?.('call:recording_error', {
          message: err instanceof Error ? err.message : String(err)
        });
      });
    }
  }, 500);
}

function finalizeCallEnded(): void {
  endCallTimer = null;
  if (!callActive) return;
  callActive = false;
  callStartedAt = undefined;
  autoRecordAttemptedForCall = false;
  hadPcInCurrentCall = false;
  if (activePcs.size === 0) {
    remoteAudioTracks.clear();
    remoteVideoTracks.clear();
    localAudioTracks.clear();
    localVideoTracks.clear();
  }
  if (isRecordingActive()) {
    stopCallRecording('call_ended').catch(() => {});
  }
  emitState();
}

function recomputeCallActivity(): void {
  for (const pc of Array.from(activePcs)) {
    if (isPeerConnectionEnded(pc)) {
      purgePeerConnection(pc);
    }
  }

  const anyConnectedPc = Array.from(activePcs).some((pc) => {
    const cs = (pc as any).connectionState;
    const ice = pc.iceConnectionState;
    return (
      cs === 'connecting' ||
      cs === 'connected' ||
      ice === 'connected' ||
      ice === 'completed'
    );
  });

  if (anyConnectedPc) {
    hadPcInCurrentCall = true;
  }

  const hasRemoteLive =
    activeUnmutedTracks(remoteAudioTracks).length > 0 ||
    activeUnmutedTracks(remoteVideoTracks).length > 0;
  const hasAnyTrack = hasAnyLiveUnmutedTrack();
  const hasCallUi = anyConnectedPc && hasAnyTrack ? false : detectCallUiInDom();

  const nowActive = computeCallActiveState({
    anyConnectedPc,
    hasAnyTrack,
    hasRemoteLive,
    hasCallUi,
    hadPcInCall: hadPcInCurrentCall
  });

  if (nowActive) {
    if (endCallTimer !== null) {
      window.clearTimeout(endCallTimer);
      endCallTimer = null;
    }

    if (!callActive) {
      callActive = true;
      callStartedAt = Date.now();
      recordingContactName = getCallContactName();
      autoRecordAttemptedForCall = false;
    }

    emitState();
    maybeAutoStartRecording();
    return;
  }

  if (callActive && endCallTimer === null) {
    endCallTimer = window.setTimeout(finalizeCallEnded, END_CALL_DEBOUNCE_MS);
  }
}

function getSourceDimensions(src: HTMLVideoElement | HTMLCanvasElement): { w: number; h: number } {
  if (src instanceof HTMLVideoElement) {
    return { w: src.videoWidth, h: src.videoHeight };
  }
  return { w: src.width, h: src.height };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawContained(
  ctx: CanvasRenderingContext2D,
  src: HTMLVideoElement | HTMLCanvasElement,
  canvasW: number,
  canvasH: number
): boolean {
  const { w, h } = getSourceDimensions(src);
  if (w <= 0 || h <= 0) return false;
  const scale = Math.min(canvasW / w, canvasH / h);
  const drawW = Math.round(w * scale);
  const drawH = Math.round(h * scale);
  const coversAll = drawW >= canvasW - 1 && drawH >= canvasH - 1;
  if (!coversAll) {
    ctx.fillStyle = '#0b141a';
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  ctx.drawImage(src, Math.round((canvasW - drawW) / 2), Math.round((canvasH - drawH) / 2), drawW, drawH);
  return true;
}

function createDynamicVideoCompositeCanvas(
  width: number,
  height: number
): {
  canvas: HTMLCanvasElement;
  renderFrame: () => void;
  cleanup: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.dataset.wapInternal = '1';
  const ctx =
    canvas.getContext('2d', { alpha: false, desynchronized: true }) || canvas.getContext('2d');

  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.fillStyle = '#0b141a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const remoteFallbackEl = document.createElement('video');
  remoteFallbackEl.muted = true;
  remoteFallbackEl.playsInline = true;
  remoteFallbackEl.autoplay = true;
  remoteFallbackEl.dataset.wapInternal = '1';
  let boundRemoteTrackId = '';

  const localFallbackEl = document.createElement('video');
  localFallbackEl.muted = true;
  localFallbackEl.playsInline = true;
  localFallbackEl.autoplay = true;
  localFallbackEl.dataset.wapInternal = '1';
  let boundLocalTrackId = '';

  const syncFallbackTrack = (
    el: HTMLVideoElement,
    track: MediaStreamTrack | undefined,
    currentId: string
  ): string => {
    const nextId = track?.id || '';
    if (nextId === currentId) return currentId;
    if (track) {
      el.srcObject = new MediaStream([track]);
      el.play().catch(() => {});
    } else {
      el.pause();
      el.srcObject = null;
    }
    return nextId;
  };

  let cachedDomSources = findLiveCallVisualSources(true);
  let lastScanAt = 0;
  let stopped = false;

  const renderFrame = () => {
    if (stopped || !ctx) return;
    const now = performance.now();

    if (now - lastScanAt >= 800) {
      lastScanAt = now;
      cachedDomSources = findLiveCallVisualSources(true);

      // Avoid running duplicate hardware/software video decoders when DOM <video> already exists
      if (cachedDomSources.remote) {
        if (boundRemoteTrackId) {
          remoteFallbackEl.pause();
          remoteFallbackEl.srcObject = null;
          boundRemoteTrackId = '';
        }
      } else {
        const latestRemote = liveTracks(remoteVideoTracks)[0];
        boundRemoteTrackId = syncFallbackTrack(remoteFallbackEl, latestRemote, boundRemoteTrackId);
      }

      if (cachedDomSources.local) {
        if (boundLocalTrackId) {
          localFallbackEl.pause();
          localFallbackEl.srcObject = null;
          boundLocalTrackId = '';
        }
      } else {
        const latestLocal = activeUnmutedTracks(localVideoTracks)[0];
        boundLocalTrackId = syncFallbackTrack(localFallbackEl, latestLocal, boundLocalTrackId);
      }
    }

    const remoteFallbackReady =
      !cachedDomSources.remote &&
      remoteFallbackEl.readyState >= 2 &&
      remoteFallbackEl.videoWidth > 0
        ? remoteFallbackEl
        : null;
    const localFallbackReady =
      !cachedDomSources.local &&
      localFallbackEl.readyState >= 2 &&
      localFallbackEl.videoWidth > 0
        ? localFallbackEl
        : null;

    const remoteSrc = cachedDomSources.remote ?? remoteFallbackReady;
    const localSrc = cachedDomSources.local ?? localFallbackReady;

    if (remoteSrc) {
      drawContained(ctx, remoteSrc, canvas.width, canvas.height);

      if (localSrc && localSrc !== remoteSrc) {
        const { w: lw, h: lh } = getSourceDimensions(localSrc);
        if (lw > 0 && lh > 0) {
          const maxPipW = Math.round(canvas.width * 0.22);
          const maxPipH = Math.round(canvas.height * 0.28);
          const scale = Math.min(maxPipW / lw, maxPipH / lh);
          const pipW = Math.round(lw * scale);
          const pipH = Math.round(lh * scale);
          const margin = Math.max(8, Math.round(canvas.width * 0.016));
          const x = canvas.width - pipW - margin;
          const y = canvas.height - pipH - margin;

          // Rectangular PiP without ctx.clip()/arcTo for minimal CPU overhead on Core i3
          ctx.drawImage(localSrc, x, y, pipW, pipH);
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 1, y - 1, pipW + 2, pipH + 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, pipW, pipH);
        }
      }
    } else if (localSrc) {
      drawContained(ctx, localSrc, canvas.width, canvas.height);
    } else {
      ctx.fillStyle = '#0b141a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  renderFrame();

  const cleanup = () => {
    stopped = true;
    remoteFallbackEl.pause();
    remoteFallbackEl.srcObject = null;
    localFallbackEl.pause();
    localFallbackEl.srcObject = null;
  };

  return { canvas, renderFrame, cleanup };
}

async function findSupportedH264VideoConfig(
  profile: VideoEncodingProfile
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') {
    return null;
  }
  const { width, height, fps, bitrate } = profile;
  const candidates: VideoEncoderConfig[] = [
    {
      codec: 'avc1.42001f', // Baseline L3.1 + hardware/realtime (lightest on Core i3)
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      latencyMode: 'realtime',
      hardwareAcceleration: 'prefer-hardware',
      framerate: fps,
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.42E01F',
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      latencyMode: 'realtime',
      hardwareAcceleration: 'prefer-hardware',
      framerate: fps,
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.42001f',
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      framerate: fps,
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.42E01F',
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      framerate: fps,
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.4d002a', // Main L4.2
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      framerate: fps,
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.42001f',
      width,
      height,
      bitrate,
      bitrateMode: 'variable',
      framerate: fps,
      hardwareAcceleration: 'prefer-software',
      avc: { format: 'avc' }
    },
    {
      codec: 'avc1.42001f',
      width,
      height,
      bitrate,
      framerate: fps,
      avc: { format: 'avc' }
    }
  ];

  for (const cfg of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported(cfg);
      if (support.supported) {
        return support.config ?? cfg;
      }
    } catch {
      // Try next codec profile
    }
  }
  return null;
}

async function isNativeAacSupported(sampleRate: number, channels: number): Promise<boolean> {
  if (typeof AudioEncoder !== 'function') return false;
  try {
    const support = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate: AUDIO_BITRATE
    });
    return Boolean(support.supported);
  } catch {
    return false;
  }
}

function concatInt16(chunks: Int16Array[], totalSamples: number): Int16Array {
  const out = new Int16Array(totalSamples);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function slicePcmChunks(
  chunks: Int16Array[],
  totalSamples: number,
  sliceSamples: number
): Int16Array[] {
  if (totalSamples <= 0 || chunks.length === 0) return [];
  const full = concatInt16(chunks, totalSamples);
  const slices: Int16Array[] = [];
  for (let offset = 0; offset < full.length; offset += sliceSamples) {
    slices.push(full.subarray(offset, Math.min(offset + sliceSamples, full.length)));
  }
  return slices;
}

function concatUint8(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

async function encodePcmToMp3WithProgress(
  pcmChunks: Int16Array[],
  totalSamples: number,
  sampleRate: number,
  onProgress: (percent: number, stage: string, detail: string) => void
): Promise<Uint8Array> {
  const sliceSamples = Math.max(4096, Math.round(sampleRate * PCM_SLICE_SECONDS));
  const slices = slicePcmChunks(pcmChunks, totalSamples, sliceSamples);
  if (slices.length === 0) return new Uint8Array(0);

  const totalSec = Math.max(1, Math.round(totalSamples / sampleRate));
  const bitrateKbps = Math.round(AUDIO_BITRATE / 1000);
  const initRes = await callBgEncoder<{ ok: boolean; sessionId?: string }>({
    type: 'MP3_ENC_INIT',
    sampleRate,
    channels: 1,
    bitrateKbps,
    totalFrames: totalSamples
  });
  const sessionId = initRes?.sessionId;
  if (!sessionId) {
    throw new Error('Falha ao iniciar codificador MP3.');
  }

  const mp3Parts: Uint8Array[] = [];
  let processedSamples = 0;

  try {
    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength);
      const pcmBase64 = bytesToBase64(bytes);
      const res = await callBgEncoder<{ ok: boolean; mp3Base64?: string }>({
        type: 'MP3_ENC_CHUNK',
        sessionId,
        pcmBase64
      });
      if (res?.mp3Base64) {
        mp3Parts.push(base64ToBytes(res.mp3Base64));
      }
      processedSamples += slice.length;
      const pct = 10 + Math.round(((i + 1) / slices.length) * 78);
      const doneSec = Math.min(totalSec, Math.round(processedSamples / sampleRate));
      onProgress(pct, 'Codificando áudio MP3...', `Parte ${i + 1}/${slices.length} • ${doneSec}s / ${totalSec}s`);
      await yieldToUi();
    }

    const flushRes = await callBgEncoder<{
      ok: boolean;
      mp3Base64?: string;
      headBase64?: string;
    }>({
      type: 'MP3_ENC_FLUSH',
      sessionId
    });
    if (flushRes?.mp3Base64) {
      mp3Parts.push(base64ToBytes(flushRes.mp3Base64));
    }
    const mp3Bytes = concatUint8(mp3Parts);
    if (flushRes?.headBase64) {
      const headBytes = base64ToBytes(flushRes.headBase64);
      if (headBytes.byteLength > 0 && headBytes.byteLength <= mp3Bytes.byteLength) {
        mp3Bytes.set(headBytes, 0);
      }
    }
    return mp3Bytes;
  } catch (err) {
    callBgEncoder({ type: 'MP3_ENC_CLOSE', sessionId }).catch(() => {});
    throw err;
  }
}

async function encodePcmToAacWithProgress(
  pcmChunks: Int16Array[],
  totalSamples: number,
  sampleRate: number,
  onProgress: (percent: number, stage: string, detail: string) => void
): Promise<EncodedChunkEntry[]> {
  const sliceSamples = Math.max(4096, Math.round(sampleRate * PCM_SLICE_SECONDS));
  const slices = slicePcmChunks(pcmChunks, totalSamples, sliceSamples);
  if (slices.length === 0) return [];

  const totalSec = Math.max(1, Math.round(totalSamples / sampleRate));

  // 1) Try native WebCodecs AudioEncoder post-call (Windows/macOS)
  if (await isNativeAacSupported(sampleRate, 1)) {
    const nativeChunks: EncodedChunkEntry[] = [];
    let audioEncoder: AudioEncoder | null = null;
    try {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          const buf = new Uint8Array(chunk.byteLength);
          chunk.copyTo(buf);
          nativeChunks.push({
            data: buf,
            type: chunk.type,
            timestamp: chunk.timestamp,
            duration: chunk.duration ?? Math.round((1024 / sampleRate) * 1_000_000),
            meta
          });
        },
        error: () => {
          // Handled via empty fallback check below
        }
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels: 1,
        bitrate: AUDIO_BITRATE
      });

      const BLOCK = 4096;
      let sampleCursor = 0;
      for (let i = 0; i < slices.length; i++) {
        const slice = slices[i];
        for (let off = 0; off < slice.length; off += BLOCK) {
          const sub = slice.subarray(off, Math.min(off + BLOCK, slice.length));
          const f32 = new Float32Array(sub.length);
          for (let j = 0; j < sub.length; j++) {
            const v = sub[j];
            f32[j] = v < 0 ? v / 32768 : v / 32767;
          }
          const ad = new AudioData({
            format: 'f32-planar',
            sampleRate,
            numberOfFrames: f32.length,
            numberOfChannels: 1,
            timestamp: Math.round((sampleCursor / sampleRate) * 1_000_000),
            data: f32
          });
          audioEncoder.encode(ad);
          ad.close();
          sampleCursor += f32.length;
        }
        const pct = 15 + Math.round(((i + 1) / slices.length) * 65);
        const doneSec = Math.min(totalSec, Math.round(sampleCursor / sampleRate));
        onProgress(pct, 'Codificando áudio AAC...', `Parte ${i + 1}/${slices.length} • ${doneSec}s / ${totalSec}s`);
        await yieldToUi();
      }

      if (audioEncoder.state === 'configured') {
        await audioEncoder.flush();
      }
      audioEncoder.close();
      audioEncoder = null;

      if (nativeChunks.length > 0) {
        return nativeChunks;
      }
    } catch {
      try {
        audioEncoder?.close();
      } catch {
        // Ignore
      }
    }
  }

  // 2) Fallback: FFmpeg WASM AAC-LC in background worker (Linux/Firefox)
  const initRes = await callBgEncoder<{ ok: boolean; sessionId?: string }>({
    type: 'AAC_ENC_INIT',
    sampleRate,
    channels: 1,
    bitrateKbps: Math.round(AUDIO_BITRATE / 1000)
  });
  const sessionId = initRes?.sessionId;
  if (!sessionId) {
    throw new Error('Falha ao iniciar codificador AAC-LC.');
  }

  const rawFrames: Uint8Array[] = [];
  let processedSamples = 0;
  try {
    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength);
      const pcmBase64 = bytesToBase64(bytes);
      const res = await callBgEncoder<{ ok: boolean; adtsBase64?: string }>({
        type: 'AAC_ENC_CHUNK',
        sessionId,
        pcmBase64
      });
      if (res?.adtsBase64) {
        const frames = parseAdtsFrames(base64ToBytes(res.adtsBase64));
        for (const f of frames) rawFrames.push(f);
      }
      processedSamples += slice.length;
      const pct = 15 + Math.round(((i + 1) / slices.length) * 65);
      const doneSec = Math.min(totalSec, Math.round(processedSamples / sampleRate));
      onProgress(pct, 'Codificando áudio AAC...', `Parte ${i + 1}/${slices.length} • ${doneSec}s / ${totalSec}s`);
      await yieldToUi();
    }

    const flushRes = await callBgEncoder<{ ok: boolean; adtsBase64?: string }>({
      type: 'AAC_ENC_FLUSH',
      sessionId
    });
    if (flushRes?.adtsBase64) {
      const frames = parseAdtsFrames(base64ToBytes(flushRes.adtsBase64));
      for (const f of frames) rawFrames.push(f);
    }
  } catch (err) {
    callBgEncoder({ type: 'AAC_ENC_CLOSE', sessionId }).catch(() => {});
    throw err;
  }

  return rawFrames.map((data, idx) => ({
    data,
    type: 'key' as const,
    timestamp: Math.round(((idx * 1024) / sampleRate) * 1_000_000),
    duration: Math.round((1024 / sampleRate) * 1_000_000),
    meta:
      idx === 0
        ? {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate,
              numberOfChannels: 1,
              description: buildAacAudioSpecificConfig(sampleRate, 1)
            }
          }
        : undefined
  }));
}

async function createAudioMixBus(
  audioSources: Array<{ track: MediaStreamTrack; isRemote: boolean }>
): Promise<ActiveAudioMix | null> {
  if (typeof AudioContext !== 'function') return null;

  let audioCtx: AudioContext | null = null;
  const sinks: HTMLAudioElement[] = [];
  const nodes: AudioNode[] = [];
  let keepAliveSource: ConstantSourceNode | null = null;

  try {
    audioCtx = createPlaybackAudioContext();
    (audioCtx as any).__wapInternal = true;
    if (audioCtx.state === 'suspended') {
      await Promise.race([
        audioCtx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 400))
      ]);
    }
    if (audioCtx.state !== 'running') {
      audioCtx.close().catch(() => {});
      return null;
    }

    const dest = audioCtx.createMediaStreamDestination();
    dest.channelCount = 1;
    dest.channelCountMode = 'explicit';

    try {
      keepAliveSource = audioCtx.createConstantSource();
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      keepAliveSource.connect(silentGain);
      silentGain.connect(dest);
      keepAliveSource.start();
      nodes.push(keepAliveSource, silentGain);
    } catch {
      // Non-fatal
    }

    const mix: ActiveAudioMix = {
      audioCtx,
      dest,
      connectedTrackIds: new Set<string>(),
      sinks,
      nodes,
      keepAliveSource
    };
    activeAudioMix = mix;

    for (const src of audioSources) {
      connectTrackToActiveMix(src.track, src.isRemote);
    }
    return mix;
  } catch {
    activeAudioMix = null;
    for (const sink of sinks) sink.srcObject = null;
    audioCtx?.close().catch(() => {});
    return null;
  }
}

function disposeAudioMix(mix: ActiveAudioMix | null): void {
  if (!mix) return;
  if (activeAudioMix === mix) activeAudioMix = null;
  for (const n of mix.nodes) {
    try {
      n.disconnect();
    } catch {
      // Ignore
    }
  }
  try {
    mix.keepAliveSource?.stop();
  } catch {
    // Ignore
  }
  for (const sink of mix.sinks) {
    sink.pause();
    sink.srcObject = null;
  }
  mix.audioCtx.close().catch(() => {});
}

async function finishAndEmitBlob(
  blob: Blob,
  startedAt: number,
  kind: 'audio' | 'video',
  contactName: string,
  baseMime: string,
  reason: 'manual' | 'call_ended'
): Promise<void> {
  if (blob.size === 0) {
    emitRef?.('call:recording_error', {
      message:
        'A gravação terminou vazia (0 bytes). Confirme que o áudio/vídeo da chamada está ativo e tente novamente.'
    });
    return;
  }

  let finalBlob = blob;
  if (baseMime.toLowerCase().includes('mp4')) {
    try {
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      const fastBytes = ensureMp4FastStart(rawBytes);
      finalBlob = new Blob([new Uint8Array(fastBytes)], { type: baseMime });
    } catch {
      // Keep original MP4 blob if FastStart check fails
    }
  }

  const durationMs = Math.max(0, Date.now() - startedAt);
  const safeName =
    contactName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40) || 'chamada';
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const ext = pickCallRecordingExtension(baseMime, kind);
  const filename = `chamada-${kind === 'video' ? 'video' : 'voz'}-${safeName}-${stamp}.${ext}`;
  const shouldDownload = reason === 'manual' || config.autoDownloadOnEnd;

  const record = {
    id: `call-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
    contactName,
    kind,
    startedAt,
    durationMs,
    mimetype: baseMime,
    filename,
    sizeBytes: finalBlob.size
  };

  if (finalBlob.size <= MAX_VAULT_BYTES) {
    try {
      const base64Data = await blobToBase64(finalBlob);
      emitRef?.('call:recording_saved', {
        record,
        base64Data,
        shouldDownload,
        downloaded: false
      });
      return;
    } catch {
      // Fall through to direct download
    }
  }

  if (shouldDownload) {
    triggerBrowserDownload(finalBlob, filename);
  }
  emitRef?.('call:recording_saved', {
    record,
    shouldDownload: false,
    downloaded: shouldDownload
  });
}

async function startWebCodecsMp4Session(
  willRecordVideo: boolean,
  profile: VideoEncodingProfile,
  h264Config: VideoEncoderConfig | null,
  audioSources: Array<{ track: MediaStreamTrack; isRemote: boolean }>
): Promise<boolean> {
  const mix = await createAudioMixBus(audioSources);
  const hasVideo = Boolean(willRecordVideo && h264Config);
  if (!mix && !hasVideo) {
    return false;
  }

  const sampleRate = mix?.audioCtx.sampleRate || 48_000;
  const frameDurationUs = Math.round(1_000_000 / profile.fps);

  const session: WebCodecsSession = {
    active: true,
    stopping: false,
    willRecordVideo,
    hasVideo,
    videoWidth: profile.width,
    videoHeight: profile.height,
    videoFps: profile.fps,
    sampleRate,
    startPerfMs: performance.now(),
    videoEncoder: null,
    videoTimer: null,
    lastVideoTsUs: -1000,
    frameIdx: 0,
    videoChunks: [],
    videoBytes: 0,
    audioRecorder: null,
    audioOpusChunks: [],
    audioOpusMime: '',
    audioBytes: 0,
    pcmChunks: [],
    pcmSamples: 0,
    audioReaderCancel: null,
    canvasCleanup: null,
    audioCleanup: mix ? () => disposeAudioMix(mix) : null
  };

  const updateEstimatedBytes = () => {
    const pcmEst = Math.round((session.pcmSamples / session.sampleRate) * (AUDIO_BITRATE / 8));
    recordedBytes = session.videoBytes + session.audioBytes + pcmEst;
    emitStateThrottled();
  };

  // 1) Ultra-lightweight native audio capture during the call:
  //    MediaRecorder Opus directly from mix.dest.stream (zero ScriptProcessorNode, zero AudioContext.destination,
  //    zero MediaStreamTrackProcessor JS callbacks). Decoded & converted to MP3/AAC post-call.
  if (mix) {
    const opusMime = pickOpusAudioRecorderMime();
    if (opusMime) {
      try {
        let audioRec: MediaRecorder;
        try {
          audioRec = new MediaRecorder(mix.dest.stream, {
            mimeType: opusMime,
            audioBitsPerSecond: OPUS_CAPTURE_BITRATE
          });
        } catch {
          audioRec = new MediaRecorder(mix.dest.stream, { mimeType: opusMime });
        }
        session.audioOpusMime = audioRec.mimeType || opusMime;
        audioRec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            session.audioOpusChunks.push(ev.data);
            session.audioBytes += ev.data.size;
            updateEstimatedBytes();
          }
        };
        audioRec.start(2500);
        session.audioRecorder = audioRec;
      } catch {
        session.audioRecorder = null;
      }
    }

    // Fallback ONLY if browser does not support MediaRecorder Opus audio capture
    if (!session.audioRecorder) {
      try {
        const proc = mix.audioCtx.createScriptProcessor(8192, 1, 1);
        const muteGain = mix.audioCtx.createGain();
        muteGain.gain.value = 0;
        const mixSource = mix.audioCtx.createMediaStreamSource(mix.dest.stream);

        proc.onaudioprocess = (ev) => {
          if (!session.active || session.stopping) return;
          const ch0 = ev.inputBuffer.getChannelData(0);
          const i16 = float32ToInt16(ch0);
          session.pcmChunks.push(i16);
          session.pcmSamples += i16.length;
          updateEstimatedBytes();
        };

        mixSource.connect(proc);
        proc.connect(muteGain);
        muteGain.connect(mix.audioCtx.destination);
        mix.nodes.push(mixSource, proc, muteGain);
        session.audioReaderCancel = () => {
          proc.onaudioprocess = null;
        };
      } catch {
        // Ignore fallback errors
      }
    }
  }

  // 2) Adaptive lightweight on-demand H.264 video capture (cooperative setTimeout pacing, no rAF/clip/shadowBlur)
  if (session.hasVideo && h264Config) {
    const comp = createDynamicVideoCompositeCanvas(profile.width, profile.height);
    session.canvasCleanup = comp.cleanup;

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        const buf = new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);
        session.videoChunks.push({
          data: buf,
          type: chunk.type,
          timestamp: chunk.timestamp,
          duration: chunk.duration ?? frameDurationUs,
          meta
        });
        session.videoBytes += buf.byteLength;
        updateEstimatedBytes();
      },
      error: (err) => {
        emitRef?.('call:recording_error', {
          message: `Erro no encoder H.264: ${err instanceof Error ? err.message : String(err)}`
        });
      }
    });

    videoEncoder.configure(h264Config);
    session.videoEncoder = videoEncoder;

    const intervalMs = Math.max(40, Math.round(1000 / profile.fps));
    const scheduleNextVideoFrame = (delayMs: number) => {
      if (!session.active || session.stopping || !session.videoEncoder) return;
      session.videoTimer = window.setTimeout(() => {
        session.videoTimer = null;
        if (!session.active || session.stopping || !session.videoEncoder) return;
        if (session.videoEncoder.state !== 'configured') return;
        if (session.videoEncoder.encodeQueueSize >= profile.maxEncodeQueue) {
          scheduleNextVideoFrame(intervalMs);
          return;
        }

        const t0 = performance.now();
        comp.renderFrame();

        const rawTsUs = Math.round((t0 - session.startPerfMs) * 1000);
        const tsUs = Math.max(session.lastVideoTsUs + 1000, rawTsUs);
        session.lastVideoTsUs = tsUs;

        let vf: VideoFrame | null = null;
        try {
          vf = new VideoFrame(comp.canvas, {
            timestamp: tsUs,
            duration: frameDurationUs
          });
          const keyFrame = session.frameIdx % (profile.fps * profile.keyframeIntervalSec) === 0;
          session.videoEncoder.encode(vf, { keyFrame });
          session.frameIdx += 1;
        } catch {
          // Ignore single frame errors
        } finally {
          vf?.close();
        }

        const cost = performance.now() - t0;
        const nextDelay = Math.max(intervalMs, Math.min(350, Math.round(cost * 3.5)));
        scheduleNextVideoFrame(nextDelay);
      }, delayMs);
    };
    scheduleNextVideoFrame(intervalMs);
  }

  webCodecsSession = session;
  recordingKind = session.hasVideo ? 'video' : 'audio';
  recordingMime = session.hasVideo ? 'video/mp4' : 'audio/mpeg';
  recordingContactName = getCallContactName();
  recordedBytes = 0;
  recordingStartedAt = Date.now();
  emitState();
  return true;
}

async function finalizeCapturedSession(
  session: WebCodecsSession,
  startedAt: number,
  kind: 'audio' | 'video',
  contactName: string,
  reason: 'manual' | 'call_ended',
  audioStopPromise: Promise<void> | null
): Promise<void> {
  let finishedCleanly = false;
  try {
    // Wait for native Opus MediaRecorder to flush final bytes, then release AudioContext immediately
    if (audioStopPromise) {
      await audioStopPromise;
    }
    session.audioCleanup?.();
    session.audioCleanup = null;

    // Decode captured Opus blob into mono Int16 PCM post-call (native C++ decodeAudioData)
    if (session.audioOpusChunks.length > 0) {
      emitEncodingProgress({
        active: true,
        stage: 'Decodificando áudio capturado...',
        percent: 8,
        kind
      });
      await yieldToUi();
      try {
        const mime = session.audioOpusMime || 'audio/webm';
        const opusBlob = new Blob(session.audioOpusChunks, { type: mime });
        session.audioOpusChunks = [];
        if (opusBlob.size > 0) {
          const decoded = await decodeAudioBlobToMonoInt16(opusBlob);
          session.pcmChunks = [decoded.pcm];
          session.pcmSamples = decoded.pcm.length;
          session.sampleRate = decoded.sampleRate;
        }
      } catch (err) {
        session.audioOpusChunks = [];
        if (!session.hasVideo) {
          throw new Error(
            `Falha ao decodificar áudio capturado: ${err instanceof Error ? err.message : String(err)}`
          );
        }
        emitRef?.('call:recording_error', {
          message: `Aviso: falha ao decodificar áudio da chamada (${err instanceof Error ? err.message : String(err)}).`
        });
      }
    }

    // AUDIO-ONLY CALL -> MP3 (audio/mpeg)
    if (!session.hasVideo) {
      const pcmChunks = session.pcmChunks;
      const totalSamples = session.pcmSamples;
      session.pcmChunks = [];
      session.pcmSamples = 0;

      if (totalSamples === 0 || pcmChunks.length === 0) {
        emitRef?.('call:recording_error', {
          message:
            'A gravação terminou vazia (0 bytes). Confirme que o áudio da chamada está ativo e tente novamente.'
        });
        return;
      }

      const mp3Bytes = await encodePcmToMp3WithProgress(
        pcmChunks,
        totalSamples,
        session.sampleRate,
        (percent, stage, detail) => {
          emitEncodingProgress({ active: true, stage, percent, detail, kind: 'audio' });
        }
      );

      if (mp3Bytes.byteLength === 0) {
        emitRef?.('call:recording_error', {
          message: 'O codificador MP3 não gerou dados de áudio.'
        });
        return;
      }

      emitEncodingProgress({
        active: true,
        stage: 'Finalizando arquivo MP3...',
        percent: 94,
        kind: 'audio'
      });
      await yieldToUi();

      const mp3Blob = new Blob([new Uint8Array(mp3Bytes)], { type: 'audio/mpeg' });
      emitEncodingProgress({
        active: true,
        stage: 'Salvando e iniciando download...',
        percent: 97,
        kind: 'audio'
      });
      await finishAndEmitBlob(mp3Blob, startedAt, 'audio', contactName, 'audio/mpeg', reason);

      finishedCleanly = true;
      emitEncodingProgress({
        active: true,
        stage: 'Arquivo MP3 pronto!',
        percent: 100,
        kind: 'audio'
      });
      window.setTimeout(() => {
        emitEncodingProgress({ active: false, stage: '', percent: 0 });
      }, 500);
      return;
    }

    // VIDEO CALL -> Non-fragmented FastStart MP4 (H.264 + AAC-LC)
    emitEncodingProgress({
      active: true,
      stage: 'Finalizando vídeo H.264...',
      percent: 8,
      kind: 'video'
    });
    if (session.videoEncoder) {
      try {
        if (session.videoEncoder.state === 'configured') {
          await session.videoEncoder.flush();
        }
      } catch {
        // Ignore flush errors
      }
      try {
        session.videoEncoder.close();
      } catch {
        // Ignore close errors
      }
      session.videoEncoder = null;
    }

    const pcmChunks = session.pcmChunks;
    const totalSamples = session.pcmSamples;
    session.pcmChunks = [];
    session.pcmSamples = 0;

    let audioEntries: EncodedChunkEntry[] = [];
    if (totalSamples > 0 && pcmChunks.length > 0) {
      try {
        audioEntries = await encodePcmToAacWithProgress(
          pcmChunks,
          totalSamples,
          session.sampleRate,
          (percent, stage, detail) => {
            emitEncodingProgress({ active: true, stage, percent, detail, kind: 'video' });
          }
        );
      } catch (err) {
        emitRef?.('call:recording_error', {
          message: `Aviso: falha ao codificar áudio AAC (${err instanceof Error ? err.message : String(err)}).`
        });
      }
    }

    const hasVideo = session.videoChunks.length > 0;
    const hasAudio = audioEntries.length > 0;

    if (!hasVideo && !hasAudio) {
      emitRef?.('call:recording_error', {
        message:
          'A gravação terminou vazia (0 bytes). Confirme que o áudio/vídeo da chamada está ativo e tente novamente.'
      });
      return;
    }

    emitEncodingProgress({
      active: true,
      stage: 'Montando arquivo MP4 compatível...',
      percent: 86,
      detail: 'Intercalando áudio e vídeo (FastStart)...',
      kind: 'video'
    });
    await yieldToUi();

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
      ...(hasVideo ? { video: { codec: 'avc', width: session.videoWidth, height: session.videoHeight } } : {}),
      ...(hasAudio ? { audio: { codec: 'aac', sampleRate: session.sampleRate, numberOfChannels: 1 } } : {})
    });

    // Interleave video and audio chunks chronologically for optimal streaming/WhatsApp playback
    let vi = 0;
    let ai = 0;
    let sentVideoMeta = false;
    let sentAudioMeta = false;

    while (vi < session.videoChunks.length || ai < audioEntries.length) {
      const nextV = session.videoChunks[vi];
      const nextA = audioEntries[ai];
      const takeVideo = nextV && (!nextA || nextV.timestamp <= nextA.timestamp);

      if (takeVideo && nextV) {
        const meta = !sentVideoMeta && nextV.meta ? (nextV.meta as EncodedVideoChunkMetadata) : nextV.meta;
        if (meta?.decoderConfig) sentVideoMeta = true;
        muxer.addVideoChunkRaw(nextV.data, nextV.type, nextV.timestamp, nextV.duration, meta);
        vi += 1;
      } else if (nextA) {
        let meta = nextA.meta as EncodedAudioChunkMetadata | undefined;
        if (!sentAudioMeta && !meta?.decoderConfig) {
          meta = {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate: session.sampleRate,
              numberOfChannels: 1,
              description: buildAacAudioSpecificConfig(session.sampleRate, 1)
            }
          };
        }
        if (meta?.decoderConfig) sentAudioMeta = true;
        muxer.addAudioChunkRaw(nextA.data, 'key', nextA.timestamp, nextA.duration, meta);
        ai += 1;
      }
    }

    muxer.finalize();
    const mp4Blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    emitEncodingProgress({
      active: true,
      stage: 'Salvando e iniciando download...',
      percent: 95,
      kind: 'video'
    });
    await finishAndEmitBlob(mp4Blob, startedAt, kind, contactName, 'video/mp4', reason);

    finishedCleanly = true;
    emitEncodingProgress({
      active: true,
      stage: 'Arquivo MP4 pronto!',
      percent: 100,
      kind: 'video'
    });
    window.setTimeout(() => {
      emitEncodingProgress({ active: false, stage: '', percent: 0 });
    }, 500);
  } catch (err) {
    emitRef?.('call:recording_error', {
      message: `Erro ao codificar gravação: ${err instanceof Error ? err.message : String(err)}`
    });
  } finally {
    if (!finishedCleanly) {
      emitEncodingProgress({ active: false, stage: '', percent: 0 });
    }
  }
}

export async function startCallRecording(options?: { recordVideo?: boolean }): Promise<CallStatePayload> {
  if (isRecordingActive()) {
    return getCallState();
  }

  for (const pc of activePcs) scanPeerConnectionTracks(pc);
  scanDomMediaTracks();

  cleanupResources = [];
  const wantVideo = options?.recordVideo ?? config.recordVideo;

  const rAudio = liveTracks(remoteAudioTracks);
  const tapAudio = liveTracks(webAudioTapTracks);
  const lAudio = liveTracks(localAudioTracks);
  const hasWebRtcVideo =
    liveTracks(remoteVideoTracks).length > 0 || activeUnmutedTracks(localVideoTracks).length > 0;
  const domVisuals = findLiveCallVisualSources(hasWebRtcVideo);
  const hasAnyVisual = Boolean(hasWebRtcVideo || domVisuals.remote || domVisuals.local);

  const audioById = new Map<string, { track: MediaStreamTrack; isRemote: boolean }>();
  // Prefer Web Audio API output tap tracks (captures headphones, Bluetooth, USB, speakers, AudioWorklet)
  for (const t of tapAudio) {
    if (t.readyState === 'live') audioById.set(t.id, { track: t, isRemote: true });
  }
  for (const t of rAudio) {
    // Avoid double-mixing if WhatsApp already routed this WebRTC track through its own AudioContext
    if (tapAudio.length > 0 && waRoutedTrackIds.has(t.id)) continue;
    if (t.readyState === 'live' && !audioById.has(t.id)) {
      audioById.set(t.id, { track: t, isRemote: true });
    }
  }
  for (const t of lAudio) {
    if (t.readyState === 'live' && !audioById.has(t.id)) {
      audioById.set(t.id, { track: t, isRemote: false });
    }
  }
  const audioSources = Array.from(audioById.values());
  const willRecordVideo = Boolean(wantVideo && hasAnyVisual);

  if (audioSources.length === 0 && !willRecordVideo) {
    throw new Error('Nenhuma chamada ativa com áudio ou vídeo em fluxo detectada para gravar.');
  }

  // Primary engine:
  // - Audio-only -> lightweight PCM capture + post-call MP3 (Chrome & Firefox)
  // - Video -> adaptive eco (360p@10fps on <=4 threads) or standard (540p@15fps) H.264 + post-call AAC-LC FastStart MP4
  const profile = resolveVideoEncodingProfile(
    config.videoQuality ?? 'auto',
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  );
  const h264Config = willRecordVideo ? await findSupportedH264VideoConfig(profile) : null;

  if (!willRecordVideo || h264Config) {
    const started = await startWebCodecsMp4Session(willRecordVideo, profile, h264Config, audioSources);
    if (started) {
      return getCallState();
    }
  }

  // Fallback engine: MediaRecorder (used only on browsers without H.264 WebCodecs, e.g., Firefox video)
  const finalStream = new MediaStream();
  const mix = await createAudioMixBus(audioSources);
  if (mix) {
    mix.dest.stream.getAudioTracks().forEach((t) => finalStream.addTrack(t));
    cleanupResources.push(() => disposeAudioMix(mix));
  } else if (audioSources.length > 0) {
    finalStream.addTrack(rAudio[0] ?? audioSources[0].track);
  }

  if (willRecordVideo) {
    const comp = createDynamicVideoCompositeCanvas(profile.width, profile.height);
    comp.renderFrame();
    const intervalMs = Math.max(50, Math.round(1000 / profile.fps));
    let stopped = false;
    let renderTimer: number | null = null;

    let stream: MediaStream;
    let manualRequestFrame: (() => void) | null = null;
    try {
      const zeroStream = comp.canvas.captureStream(0);
      const vTrack = zeroStream.getVideoTracks()[0] as MediaStreamTrack & {
        requestFrame?: () => void;
      };
      if (vTrack && typeof vTrack.requestFrame === 'function') {
        stream = zeroStream;
        manualRequestFrame = () => vTrack.requestFrame!();
      } else {
        zeroStream.getTracks().forEach((t) => t.stop());
        stream = comp.canvas.captureStream(profile.fps);
      }
    } catch {
      stream = comp.canvas.captureStream(profile.fps);
    }

    const scheduleRender = (delayMs: number) => {
      if (stopped) return;
      renderTimer = window.setTimeout(() => {
        renderTimer = null;
        if (stopped) return;
        const t0 = performance.now();
        comp.renderFrame();
        manualRequestFrame?.();
        const cost = performance.now() - t0;
        scheduleRender(Math.max(intervalMs, Math.min(350, Math.round(cost * 3.5))));
      }, delayMs);
    };
    manualRequestFrame?.();
    scheduleRender(intervalMs);

    finalStream.addTrack(stream.getVideoTracks()[0]);
    cleanupResources.push(() => {
      stopped = true;
      if (renderTimer !== null) window.clearTimeout(renderTimer);
      comp.cleanup();
      stream.getTracks().forEach((t) => t.stop());
    });
  }

  recordingKind = willRecordVideo ? 'video' : 'audio';
  recordingMime = pickRecorderMime(willRecordVideo);
  recordingContactName = getCallContactName();
  recordedChunks = [];
  recordedBytes = 0;

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(finalStream, {
      mimeType: recordingMime,
      ...(willRecordVideo ? { videoBitsPerSecond: profile.bitrate } : {}),
      audioBitsPerSecond: AUDIO_BITRATE
    });
  } catch {
    try {
      recorder = new MediaRecorder(finalStream, { mimeType: recordingMime });
    } catch {
      recorder = new MediaRecorder(finalStream);
      recordingMime = recorder.mimeType || recordingMime;
    }
  }

  mediaRecorder = recorder;
  recordingStartedAt = Date.now();

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      recordedChunks.push(ev.data);
      recordedBytes += ev.data.size;
      emitState();
    }
  };

  recorder.onerror = () => {
    emitRef?.('call:recording_error', {
      message: 'Falha interna do MediaRecorder durante a gravação.'
    });
  };

  recorder.start(4000);
  emitState();
  return getCallState();
}

export async function stopCallRecording(reason: 'manual' | 'call_ended' = 'manual'): Promise<void> {
  if (webCodecsSession) {
    const session = webCodecsSession;
    session.stopping = true;
    session.active = false;
    webCodecsSession = null;

    const startedAt = recordingStartedAt ?? Date.now();
    const kind = session.hasVideo ? 'video' : 'audio';
    const contactName = recordingContactName || 'Chamada WhatsApp';

    if (session.videoTimer !== null) {
      window.clearTimeout(session.videoTimer);
      session.videoTimer = null;
    }
    if (session.audioReaderCancel) {
      try {
        session.audioReaderCancel();
      } catch {
        // Ignore
      }
      session.audioReaderCancel = null;
    }
    session.canvasCleanup?.();
    session.canvasCleanup = null;

    let audioStopPromise: Promise<void> | null = null;
    if (session.audioRecorder && session.audioRecorder.state !== 'inactive') {
      audioStopPromise = stopMediaRecorderAsync(session.audioRecorder, 2500);
      session.audioRecorder = null;
    } else {
      session.audioRecorder = null;
      session.audioCleanup?.();
      session.audioCleanup = null;
    }

    recordingStartedAt = undefined;
    recordedBytes = 0;
    emitState();

    emitEncodingProgress({
      active: true,
      stage: session.hasVideo ? 'Finalizando vídeo H.264...' : 'Preparando codificação MP3...',
      percent: 4,
      detail: 'A gravação foi encerrada. Processando arquivo...',
      kind
    });

    // Run post-call decoding + encoding asynchronously so RPC returns immediately (never times out on Core i3)
    void finalizeCapturedSession(session, startedAt, kind, contactName, reason, audioStopPromise);
    return;
  }

  const recorder = mediaRecorder;
  if (!recorder || recorder.state === 'inactive') {
    mediaRecorder = null;
    recordingStartedAt = undefined;
    recordedBytes = 0;
    emitState();
    return;
  }

  const startedAt = recordingStartedAt ?? Date.now();
  const kind = recordingKind;
  const contactName = recordingContactName || 'Chamada WhatsApp';
  const rawMime = recorder.mimeType || recordingMime;
  const baseMime =
    rawMime.split(';')[0].trim() || (kind === 'video' ? 'video/mp4' : 'audio/mp4');

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(finish, 3000);
    recorder.onstop = () => {
      window.clearTimeout(timer);
      finish();
    };
    try {
      recorder.requestData();
    } catch {
      // Ignore
    }
    try {
      recorder.stop();
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });

  mediaRecorder = null;
  recordingStartedAt = undefined;
  recordedBytes = 0;
  const chunks = recordedChunks;
  recordedChunks = [];

  for (const fn of cleanupResources) {
    try {
      fn();
    } catch {
      // Ignore
    }
  }
  cleanupResources = [];
  emitState();

  emitEncodingProgress({
    active: true,
    stage: 'Salvando gravação...',
    percent: 70,
    kind
  });
  try {
    const blob = new Blob(chunks, { type: baseMime });
    await finishAndEmitBlob(blob, startedAt, kind, contactName, baseMime, reason);
  } finally {
    emitEncodingProgress({ active: false, stage: '', percent: 0 });
  }
}

export function updateCallRecorderConfig(next: Partial<CallRecordingSettings>): void {
  config = { ...config, ...next };
  if (config.enabled && config.autoRecord && callActive && !isRecordingActive()) {
    maybeAutoStartRecording();
  }
}

function wrapPeerConnectionCtor(OrigPC: typeof RTCPeerConnection): typeof RTCPeerConnection {
  const WrappedPC = function (this: RTCPeerConnection, cfg?: RTCConfiguration) {
    const pc = new OrigPC(cfg);
    activePcs.add(pc);

    pc.addEventListener('track', (ev) => {
      if (ev.track) {
        trackPcOwnership(pc, ev.track);
        registerTrack(ev.track, true, true);
      }
    });

    const origAddTrack = pc.addTrack.bind(pc);
    pc.addTrack = function (track: MediaStreamTrack, ...streams: MediaStream[]) {
      trackPcOwnership(pc, track);
      registerTrack(track, false);
      return origAddTrack(track, ...streams);
    };

    if (typeof pc.addTransceiver === 'function') {
      const origAddTransceiver = pc.addTransceiver.bind(pc);
      pc.addTransceiver = function (
        trackOrKind: MediaStreamTrack | string,
        init?: RTCRtpTransceiverInit
      ) {
        if (typeof trackOrKind !== 'string' && trackOrKind) {
          trackPcOwnership(pc, trackOrKind);
          registerTrack(trackOrKind, false);
        }
        const transceiver = origAddTransceiver(trackOrKind as any, init);
        if (transceiver?.receiver?.track) {
          trackPcOwnership(pc, transceiver.receiver.track);
          registerTrack(transceiver.receiver.track, true);
        }
        return transceiver;
      };
    }

    if (typeof pc.close === 'function') {
      const origClose = pc.close.bind(pc);
      pc.close = function () {
        const res = origClose();
        purgePeerConnection(pc);
        recomputeCallActivity();
        return res;
      };
    }

    if (typeof pc.setRemoteDescription === 'function') {
      const origSetRemote = pc.setRemoteDescription.bind(pc);
      pc.setRemoteDescription = function (
        ...args: Parameters<RTCPeerConnection['setRemoteDescription']>
      ) {
        const res = origSetRemote(...args);
        if (res && typeof res.then === 'function') {
          res
            .then(() => {
              scanPeerConnectionTracks(pc);
              recomputeCallActivity();
            })
            .catch(() => {});
        }
        return res;
      } as RTCPeerConnection['setRemoteDescription'];
    }

    const onState = () => {
      if (isPeerConnectionEnded(pc)) {
        purgePeerConnection(pc);
      } else {
        scanPeerConnectionTracks(pc);
      }
      recomputeCallActivity();
    };
    pc.addEventListener('connectionstatechange', onState);
    pc.addEventListener('iceconnectionstatechange', onState);
    pc.addEventListener('signalingstatechange', onState);

    return pc;
  } as unknown as typeof RTCPeerConnection;

  WrappedPC.prototype = OrigPC.prototype;
  Object.setPrototypeOf(WrappedPC, OrigPC);
  return WrappedPC;
}

export function installCallRecorderHooks(emit: EmitFn): void {
  emitRef = emit;
  if (installed) return;
  installed = true;

  const OrigPC = window.RTCPeerConnection;
  if (typeof OrigPC === 'function') {
    window.RTCPeerConnection = wrapPeerConnectionCtor(OrigPC);
  }
  const OrigWebkitPC = (window as any).webkitRTCPeerConnection;
  if (typeof OrigWebkitPC === 'function' && OrigWebkitPC !== OrigPC) {
    (window as any).webkitRTCPeerConnection = wrapPeerConnectionCtor(OrigWebkitPC);
  }

  try {
    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
    if (desc && desc.configurable && typeof desc.set === 'function' && typeof desc.get === 'function') {
      Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        get() {
          return desc.get!.call(this);
        },
        set(value: MediaProvider | null) {
          desc.set!.call(this, value);
          if (value instanceof MediaStream) {
            for (const t of value.getTracks()) {
              const isAlreadyLocal = localAudioTracks.has(t) || localVideoTracks.has(t);
              if (!isAlreadyLocal) registerTrack(t, true, true);
            }
          }
        }
      });
    }
  } catch {
    // Ignore if browser disallows redefining srcObject descriptor
  }

  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    const origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
      const stream = await origGUM(constraints);
      for (const t of stream.getTracks()) {
        registerTrack(t, false);
      }
      return stream;
    };
  }

  // Passive Web Audio API output tap: captures audio routed to ANY output device
  // (wired/Bluetooth/USB headphones, speakers, HDMI, AudioWorklet nodes)
  if (typeof AudioNode === 'function' && typeof AudioDestinationNode === 'function') {
    const origConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (this: AudioNode, destination: any, ...rest: any[]) {
      const result = (origConnect as any).call(this, destination, ...rest);
      try {
        const ctx = this.context as any;
        if (
          destination instanceof AudioDestinationNode &&
          ctx &&
          !ctx.__wapInternal &&
          typeof ctx.createMediaStreamDestination === 'function' &&
          !tappedOutputNodes.has(this)
        ) {
          tappedOutputNodes.add(this);
          let tapDest = waCtxTapMap.get(ctx);
          if (!tapDest) {
            tapDest = ctx.createMediaStreamDestination();
            waCtxTapMap.set(ctx, tapDest!);
          }
          (origConnect as any).call(this, tapDest);
          const tapTrack = tapDest!.stream.getAudioTracks()[0];
          registerWebAudioTapTrack(tapTrack);
        }
      } catch {
        // Never break WhatsApp's own audio graph
      }
      return result;
    } as typeof AudioNode.prototype.connect;

    const origDisconnect = AudioNode.prototype.disconnect;
    AudioNode.prototype.disconnect = function (this: AudioNode, ...args: any[]) {
      const result = (origDisconnect as any).apply(this, args);
      tappedOutputNodes.delete(this);
      return result;
    } as typeof AudioNode.prototype.disconnect;
  }

  if (typeof AudioContext === 'function' && typeof AudioContext.prototype.createMediaStreamSource === 'function') {
    const origCreateMSS = AudioContext.prototype.createMediaStreamSource;
    AudioContext.prototype.createMediaStreamSource = function (
      this: AudioContext,
      mediaStream: MediaStream
    ) {
      try {
        if (!(this as any).__wapInternal && mediaStream instanceof MediaStream) {
          for (const t of mediaStream.getAudioTracks()) {
            waRoutedTrackIds.add(t.id);
            t.addEventListener('ended', () => waRoutedTrackIds.delete(t.id), { once: true });
          }
        }
      } catch {
        // Ignore
      }
      return origCreateMSS.call(this, mediaStream);
    };
  }

  // Passive HTMLMediaElement.prototype.play hook to catch detached/late audio elements
  if (typeof HTMLMediaElement === 'function' && typeof HTMLMediaElement.prototype.play === 'function') {
    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      try {
        if (this.dataset?.wapInternal !== '1') {
          if (this.srcObject instanceof MediaStream) {
            for (const t of this.srcObject.getTracks()) {
              const isAlreadyLocal = localAudioTracks.has(t) || localVideoTracks.has(t);
              if (!isAlreadyLocal) registerTrack(t, true, true);
            }
          } else if (
            callActive &&
            (this instanceof HTMLAudioElement || !this.closest('#main [data-id]'))
          ) {
            const capFn =
              (this as any).captureStream || (this as any).mozCaptureStream;
            if (typeof capFn === 'function') {
              const cs: MediaStream = capFn.call(this);
              const captured: MediaStreamTrack[] = [];
              for (const t of cs.getAudioTracks()) {
                if (!localAudioTracks.has(t)) {
                  registerTrack(t, true, true);
                  captured.push(t);
                }
              }
              if (captured.length > 0) {
                const cleanupCaptured = () => {
                  for (const t of captured) {
                    remoteAudioTracks.delete(t);
                  }
                  recomputeCallActivity();
                };
                this.addEventListener('ended', cleanupCaptured, { once: true });
                this.addEventListener('pause', cleanupCaptured, { once: true });
              }
            }
          }
        }
      } catch {
        // Never break playback
      }
      return origPlay.call(this);
    };
  }

  if (pollTimer === null) {
    pollTimer = window.setInterval(() => {
      for (const pc of Array.from(activePcs)) scanPeerConnectionTracks(pc);
      scanDomMediaTracks();
      recomputeCallActivity();
    }, 1500);
  }
}
