import type { CallRecordingSettings, CallStatePayload } from '@shared/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type EmitFn = (event: string, payload: unknown) => void;

const MAX_VAULT_BYTES = 40 * 1024 * 1024; // 40 MB max stored in IndexedDB; download still happens for larger files

let emitRef: EmitFn | null = null;
let installed = false;

let config: CallRecordingSettings = {
  enabled: true,
  autoRecord: false,
  recordVideo: true,
  autoDownloadOnEnd: true
};

const activePcs = new Set<RTCPeerConnection>();
const localAudioTracks = new Set<MediaStreamTrack>();
const remoteAudioTracks = new Set<MediaStreamTrack>();
const localVideoTracks = new Set<MediaStreamTrack>();
const remoteVideoTracks = new Set<MediaStreamTrack>();

let callActive = false;
let callStartedAt: number | undefined;
let autoRecordAttemptedForCall = false;

let mediaRecorder: MediaRecorder | null = null;
let recordedChunks: Blob[] = [];
let recordingStartedAt: number | undefined;
let recordingKind: 'audio' | 'video' = 'audio';
let recordingMime = 'audio/webm';
let recordingContactName = 'Chamada WhatsApp';
let cleanupResources: Array<() => void> = [];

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
  return alive;
}

function hasAnyVideo(): boolean {
  if (liveTracks(remoteVideoTracks).length > 0 || liveTracks(localVideoTracks).length > 0) {
    return true;
  }
  const videos = Array.from(document.querySelectorAll('video')) as HTMLVideoElement[];
  return videos.some((v) => v.srcObject instanceof MediaStream && v.srcObject.getVideoTracks().some((t) => t.readyState === 'live'));
}

export function getCallState(): CallStatePayload {
  return {
    active: callActive,
    recording: Boolean(mediaRecorder && mediaRecorder.state === 'recording'),
    hasVideo: hasAnyVideo(),
    startedAt: callStartedAt,
    recordingStartedAt,
    contactName: callActive || mediaRecorder ? recordingContactName || getCallContactName() : undefined
  };
}

function emitState(): void {
  emitRef?.('call:state', getCallState());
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
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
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

function registerTrack(track: MediaStreamTrack | null | undefined, isRemote: boolean): void {
  if (!track || track.readyState !== 'live') return;
  const set = trackSetFor(isRemote, track.kind);
  if (!set) return;
  set.add(track);
  track.addEventListener(
    'ended',
    () => {
      set.delete(track);
      recomputeCallActivity();
    },
    { once: true }
  );
  recomputeCallActivity();
}

function recomputeCallActivity(): void {
  const anyConnectedPc = Array.from(activePcs).some((pc) => {
    const cs = (pc as any).connectionState;
    const ice = pc.iceConnectionState;
    return cs === 'connected' || ice === 'connected' || ice === 'completed';
  });

  const hasLiveMedia =
    liveTracks(remoteAudioTracks).length > 0 ||
    liveTracks(remoteVideoTracks).length > 0;

  const nowActive = anyConnectedPc && hasLiveMedia;

  if (nowActive && !callActive) {
    callActive = true;
    callStartedAt = Date.now();
    recordingContactName = getCallContactName();
    autoRecordAttemptedForCall = false;
    emitState();

    if (config.enabled && config.autoRecord && !autoRecordAttemptedForCall) {
      autoRecordAttemptedForCall = true;
      window.setTimeout(() => {
        if (callActive && !mediaRecorder) {
          startCallRecording({ recordVideo: config.recordVideo }).catch(() => {});
        }
      }, 600);
    }
    return;
  }

  if (!nowActive && callActive) {
    callActive = false;
    callStartedAt = undefined;
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopCallRecording('call_ended').catch(() => {});
    }
    emitState();
  } else if (nowActive) {
    emitState();
  }
}

function createVideoCompositeTrack(
  remoteVideo: MediaStreamTrack,
  localVideo?: MediaStreamTrack
): { track: MediaStreamTrack; cleanup: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');

  const remoteEl = document.createElement('video');
  remoteEl.muted = true;
  remoteEl.playsInline = true;
  remoteEl.srcObject = new MediaStream([remoteVideo]);
  remoteEl.play().catch(() => {});

  let localEl: HTMLVideoElement | null = null;
  if (localVideo) {
    localEl = document.createElement('video');
    localEl.muted = true;
    localEl.playsInline = true;
    localEl.srcObject = new MediaStream([localVideo]);
    localEl.play().catch(() => {});
  }

  let rafId = 0;
  let stopped = false;

  const draw = () => {
    if (stopped) return;
    if (ctx) {
      ctx.fillStyle = '#0b141a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (remoteEl.readyState >= 2 && remoteEl.videoWidth > 0) {
        const scale = Math.min(
          canvas.width / remoteEl.videoWidth,
          canvas.height / remoteEl.videoHeight
        );
        const w = remoteEl.videoWidth * scale;
        const h = remoteEl.videoHeight * scale;
        ctx.drawImage(remoteEl, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      }

      if (localEl && localEl.readyState >= 2 && localEl.videoWidth > 0) {
        const pipW = 240;
        const pipH = Math.round((localEl.videoHeight / localEl.videoWidth) * pipW) || 135;
        const x = canvas.width - pipW - 20;
        const y = canvas.height - pipH - 20;
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1, y - 1, pipW + 2, pipH + 2);
        ctx.drawImage(localEl, x, y, pipW, pipH);
      }
    }
    rafId = requestAnimationFrame(draw);
  };
  draw();

  const stream = canvas.captureStream(24);
  const track = stream.getVideoTracks()[0];

  const cleanup = () => {
    stopped = true;
    cancelAnimationFrame(rafId);
    remoteEl.srcObject = null;
    if (localEl) localEl.srcObject = null;
    stream.getTracks().forEach((t) => t.stop());
  };

  return { track, cleanup };
}

export async function startCallRecording(options?: { recordVideo?: boolean }): Promise<CallStatePayload> {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    return getCallState();
  }

  cleanupResources = [];
  const wantVideo = options?.recordVideo ?? config.recordVideo;

  const rAudio = liveTracks(remoteAudioTracks);
  const lAudio = liveTracks(localAudioTracks);
  const rVideo = liveTracks(remoteVideoTracks);
  const lVideo = liveTracks(localVideoTracks);

  // Fallback: pull live tracks from visible <video>/<audio> elements if WebRTC hooks missed them
  if (rAudio.length === 0 && lAudio.length === 0 && rVideo.length === 0) {
    const mediaEls = Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[];
    for (const el of mediaEls) {
      if (el.srcObject instanceof MediaStream) {
        for (const t of el.srcObject.getAudioTracks()) {
          if (t.readyState === 'live') rAudio.push(t);
        }
        for (const t of el.srcObject.getVideoTracks()) {
          if (t.readyState === 'live') rVideo.push(t);
        }
      } else if (
        !el.paused &&
        (typeof (el as any).captureStream === 'function' ||
          typeof (el as any).mozCaptureStream === 'function')
      ) {
        try {
          const cs: MediaStream =
            typeof (el as any).captureStream === 'function'
              ? (el as any).captureStream()
              : (el as any).mozCaptureStream();
          for (const t of cs.getAudioTracks()) rAudio.push(t);
          for (const t of cs.getVideoTracks()) rVideo.push(t);
        } catch {
          // Cross-origin or unsupported element
        }
      }
    }
  }

  const audioSources = [...rAudio, ...lAudio];
  const willRecordVideo = Boolean(wantVideo && (rVideo.length > 0 || lVideo.length > 0));

  if (audioSources.length === 0 && !willRecordVideo) {
    throw new Error('Nenhuma chamada ativa com áudio ou vídeo detectada para gravar.');
  }

  const finalStream = new MediaStream();

  // Mix remote + local audio silently via AudioContext
  if (audioSources.length > 0) {
    const audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const clonedForAudio: MediaStreamTrack[] = [];
    for (const srcTrack of audioSources) {
      try {
        const cloned = srcTrack.clone();
        clonedForAudio.push(cloned);
        const ms = new MediaStream([cloned]);
        const node = audioCtx.createMediaStreamSource(ms);
        node.connect(dest);
      } catch {
        // Ignore single broken track
      }
    }
    dest.stream.getAudioTracks().forEach((t) => finalStream.addTrack(t));
    cleanupResources.push(() => {
      clonedForAudio.forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    });
  }

  // Video composition (remote full + optional local PiP)
  if (willRecordVideo) {
    const primary = rVideo[0] ?? lVideo[0];
    const secondary = rVideo[0] && lVideo[0] ? lVideo[0] : undefined;
    if (primary) {
      if (secondary) {
        const clonedPrimary = primary.clone();
        const clonedSecondary = secondary.clone();
        const comp = createVideoCompositeTrack(clonedPrimary, clonedSecondary);
        finalStream.addTrack(comp.track);
        cleanupResources.push(() => {
          comp.cleanup();
          clonedPrimary.stop();
          clonedSecondary.stop();
        });
      } else {
        const clonedPrimary = primary.clone();
        finalStream.addTrack(clonedPrimary);
        cleanupResources.push(() => clonedPrimary.stop());
      }
    }
  }

  recordingKind = willRecordVideo ? 'video' : 'audio';
  recordingMime = pickRecorderMime(willRecordVideo);
  recordingContactName = getCallContactName();
  recordedChunks = [];

  const recorder = new MediaRecorder(finalStream, { mimeType: recordingMime });
  mediaRecorder = recorder;
  recordingStartedAt = Date.now();

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
  };

  recorder.start(1000);
  emitState();
  return getCallState();
}

export async function stopCallRecording(reason: 'manual' | 'call_ended' = 'manual'): Promise<void> {
  const recorder = mediaRecorder;
  if (!recorder || recorder.state === 'inactive') {
    mediaRecorder = null;
    recordingStartedAt = undefined;
    emitState();
    return;
  }

  const startedAt = recordingStartedAt ?? Date.now();
  const kind = recordingKind;
  const contactName = recordingContactName || 'Chamada WhatsApp';
  const mime = recordingMime;

  await new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
    try {
      recorder.stop();
    } catch {
      resolve();
    }
  });

  mediaRecorder = null;
  recordingStartedAt = undefined;
  const chunks = recordedChunks;
  recordedChunks = [];

  for (const fn of cleanupResources) {
    try {
      fn();
    } catch {
      // Ignore cleanup errors
    }
  }
  cleanupResources = [];
  emitState();

  const blob = new Blob(chunks, { type: mime });
  if (blob.size === 0) return;

  const durationMs = Math.max(0, Date.now() - startedAt);
  const safeName =
    contactName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40) || 'chamada';
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const ext = (blob.type || mime).toLowerCase().includes('ogg') ? 'ogg' : 'webm';
  const filename = `chamada-${kind === 'video' ? 'video' : 'voz'}-${safeName}-${stamp}.${ext}`;

  const shouldDownload = reason === 'manual' || config.autoDownloadOnEnd;
  if (shouldDownload) {
    triggerBrowserDownload(blob, filename);
  }

  const record = {
    id: `call-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
    contactName,
    kind,
    startedAt,
    durationMs,
    mimetype: blob.type || mime,
    filename,
    sizeBytes: blob.size
  };

  if (blob.size <= MAX_VAULT_BYTES) {
    try {
      const base64Data = await blobToBase64(blob);
      emitRef?.('call:recording_saved', { record, base64Data, downloaded: shouldDownload });
    } catch {
      emitRef?.('call:recording_saved', { record, downloaded: shouldDownload });
    }
  } else {
    emitRef?.('call:recording_saved', { record, downloaded: shouldDownload });
  }
}

export function updateCallRecorderConfig(next: Partial<CallRecordingSettings>): void {
  config = { ...config, ...next };
}

export function installCallRecorderHooks(emit: EmitFn): void {
  emitRef = emit;
  if (installed) return;
  installed = true;

  // 1) Wrap RTCPeerConnection transparently (zero signaling, strictly passive)
  const OrigPC = window.RTCPeerConnection;
  if (typeof OrigPC === 'function') {
    const WrappedPC = function (this: RTCPeerConnection, cfg?: RTCConfiguration) {
      const pc = new OrigPC(cfg);
      activePcs.add(pc);

      pc.addEventListener('track', (ev) => {
        if (ev.track) registerTrack(ev.track, true);
      });

      const origAddTrack = pc.addTrack.bind(pc);
      pc.addTrack = function (track: MediaStreamTrack, ...streams: MediaStream[]) {
        registerTrack(track, false);
        return origAddTrack(track, ...streams);
      };

      const onState = () => {
        const cs = (pc as any).connectionState;
        const ice = pc.iceConnectionState;
        if (cs === 'closed' || cs === 'failed' || ice === 'closed' || ice === 'failed') {
          activePcs.delete(pc);
        }
        recomputeCallActivity();
      };
      pc.addEventListener('connectionstatechange', onState);
      pc.addEventListener('iceconnectionstatechange', onState);

      return pc;
    } as unknown as typeof RTCPeerConnection;

    WrappedPC.prototype = OrigPC.prototype;
    Object.setPrototypeOf(WrappedPC, OrigPC);
    window.RTCPeerConnection = WrappedPC;
  }

  // 2) Wrap getUserMedia passively to capture local mic/cam tracks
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
}
