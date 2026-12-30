import { useCallback, useEffect, useRef, useState } from 'react';
import { formatCallDuration } from '@shared/mediaUtils';
import {
  getOnboardingCompleted,
  getSettings,
  onSettingsChanged,
  setOnboardingCompleted
} from '@shared/storage';
import type { ActiveChatInfo, CallEncodingProgressPayload, CallStatePayload } from '@shared/types';
import { onWaEvent, waBridge } from '../bridge';
import { onOverlay } from '../eventBus';
import { AiAssistantModal } from './modals/AiAssistantModal';
import { CallRecordingsModal } from './modals/CallRecordingsModal';
import { ChatInfoDrawer } from './modals/ChatInfoDrawer';
import { DeletedVaultModal } from './modals/DeletedVaultModal';
import { GeminiOnboardingModal } from './modals/GeminiOnboardingModal';
import { NewChatModal } from './modals/NewChatModal';
import { QuickRepliesModal } from './modals/QuickRepliesModal';
import { SaveContactModal } from './modals/SaveContactModal';
import { SettingsDrawer } from './modals/SettingsDrawer';
import { TaskModal } from './modals/TaskModal';

type ActiveModal =
  | null
  | 'ai'
  | 'new_chat'
  | 'quick_replies'
  | 'tasks'
  | 'save_contact'
  | 'chat_info'
  | 'vault'
  | 'call_recordings'
  | 'settings'
  | 'onboarding';

interface ToastItem {
  id: number;
  title: string;
  message?: string;
  tone: 'info' | 'success' | 'error';
}

const CALL_BAR_POS_KEY = 'wap_call_bar_pos';

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadCallBarPos(): { x: number; y: number } | null {
  try {
    const raw = window.localStorage.getItem(CALL_BAR_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return {
        x: Math.max(8, Math.min(window.innerWidth - 180, parsed.x)),
        y: Math.max(8, Math.min(window.innerHeight - 52, parsed.y))
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function ContentApp() {
  const [modal, setModal] = useState<ActiveModal>(null);
  const [chatInfo, setChatInfo] = useState<ActiveChatInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [callRecordingEnabled, setCallRecordingEnabled] = useState(true);
  const [callState, setCallState] = useState<CallStatePayload>({
    active: false,
    recording: false,
    hasVideo: false
  });
  const [encodingProgress, setEncodingProgress] = useState<CallEncodingProgressPayload | null>(null);
  const [wantVideo, setWantVideo] = useState(true);
  const [nowTick, setNowTick] = useState(Date.now());
  const [barPinned, setBarPinned] = useState(false);
  const [barDismissedForCallAt, setBarDismissedForCallAt] = useState<number | null>(null);
  const [barPos, setBarPos] = useState<{ x: number; y: number } | null>(() => loadCallBarPos());
  const [isDraggingBar, setIsDraggingBar] = useState(false);

  const callBarRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  const pushToast = useCallback(
    (title: string, message?: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, title, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const openWithChatInfo = useCallback(async (target: ActiveModal) => {
    try {
      const info = await waBridge.getActiveChatInfo();
      setChatInfo(info);
    } catch {
      setChatInfo(null);
    }
    setModal(target);
  }, []);

  useEffect(() => {
    getSettings()
      .then((s) => setCallRecordingEnabled(Boolean(s.callRecording?.enabled)))
      .catch(() => {});
    return onSettingsChanged((s) => {
      setCallRecordingEnabled(Boolean(s.callRecording?.enabled));
    });
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      Promise.all([getOnboardingCompleted(), getSettings()])
        .then(([done, settings]) => {
          if (done) return;
          if (settings.ai.geminiApiKey.trim() || settings.ai.openaiApiKey.trim()) {
            setOnboardingCompleted(true).catch(() => {});
            return;
          }
          setModal((prev) => prev ?? 'onboarding');
        })
        .catch(() => {});
    }, 1200);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    waBridge.getCallState().then(setCallState).catch(() => {});
    const offCall = onWaEvent<CallStatePayload>('call:state', (next) => {
      setCallState(next);
    });
    const offEnc = onWaEvent<CallEncodingProgressPayload>('call:encoding_progress', (next) => {
      setEncodingProgress(next?.active ? next : null);
    });
    const offReady = onWaEvent('bridge:ready', () => {
      waBridge.getCallState().then(setCallState).catch(() => {});
    });
    return () => {
      offCall();
      offEnc();
      offReady();
    };
  }, []);

  useEffect(() => {
    if (!callState.recording) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [callState.recording]);

  useEffect(() => {
    const onResize = () => {
      setBarPos((prev) => {
        if (!prev) return null;
        const rect = callBarRef.current?.getBoundingClientRect();
        const w = rect?.width ?? 240;
        const h = rect?.height ?? 44;
        return {
          x: Math.max(8, Math.min(window.innerWidth - w - 8, prev.x)),
          y: Math.max(8, Math.min(window.innerHeight - h - 8, prev.y))
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, label, a')) return;
    const bar = callBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    dragOffsetRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    setIsDraggingBar(true);
    try {
      bar.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    setBarPos({ x: rect.left, y: rect.top });
  };

  const handleBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    const bar = callBarRef.current;
    const w = bar?.getBoundingClientRect().width ?? 240;
    const h = bar?.getBoundingClientRect().height ?? 44;
    const nextX = Math.max(8, Math.min(window.innerWidth - w - 8, e.clientX - dragOffsetRef.current.dx));
    const nextY = Math.max(8, Math.min(window.innerHeight - h - 8, e.clientY - dragOffsetRef.current.dy));
    setBarPos({ x: nextX, y: nextY });
  };

  const handleBarPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    setIsDraggingBar(false);
    try {
      callBarRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    setBarPos((prev) => {
      if (prev) {
        try {
          window.localStorage.setItem(CALL_BAR_POS_KEY, JSON.stringify(prev));
        } catch {
          // Ignore storage errors
        }
      }
      return prev;
    });
  };

  useEffect(() => {
    return onOverlay((ev) => {
      switch (ev.type) {
        case 'open_ai':
          openWithChatInfo('ai');
          break;
        case 'open_new_chat':
          setModal('new_chat');
          break;
        case 'open_quick_replies':
          setModal('quick_replies');
          break;
        case 'open_tasks':
          openWithChatInfo('tasks');
          break;
        case 'open_save_contact':
          openWithChatInfo('save_contact');
          break;
        case 'open_chat_info':
          openWithChatInfo('chat_info');
          break;
        case 'open_vault':
          setModal('vault');
          break;
        case 'open_call_recordings':
          setModal('call_recordings');
          break;
        case 'open_settings':
          setModal('settings');
          break;
        case 'toast':
          pushToast(ev.title, ev.message, ev.tone ?? 'info');
          break;
      }
    });
  }, [openWithChatInfo, pushToast]);

  const handleStartRec = async () => {
    try {
      const next = await waBridge.startCallRecording({ recordVideo: wantVideo });
      setCallState(next);
      pushToast('Gravação iniciada', 'Modo silencioso (sem aviso à outra parte).', 'info');
    } catch (err) {
      pushToast('Erro ao gravar', err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleStopRec = async () => {
    try {
      const next = await waBridge.stopCallRecording();
      setCallState(next);
    } catch (err) {
      pushToast('Erro ao salvar gravação', err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const elapsed = callState.recordingStartedAt
    ? formatCallDuration(nowTick - callState.recordingStartedAt)
    : '00:00';

  const isBarDismissed =
    !callState.recording &&
    !barPinned &&
    callState.active &&
    barDismissedForCallAt !== null &&
    barDismissedForCallAt === (callState.startedAt ?? -1);

  return (
    <>
      <div className="wap-toast-stack">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`wap-toast ${t.tone === 'error' ? 'wap-toast-error' : ''}`}
          >
            <div className="wap-toast-title">{t.title}</div>
            {t.message && <div className="wap-toast-msg">{t.message}</div>}
          </div>
        ))}
      </div>

      {callRecordingEnabled && ((callState.active && !isBarDismissed) || callState.recording || barPinned) && (
        <div
          ref={callBarRef}
          className={`wap-call-bar ${isDraggingBar ? 'wap-call-bar-dragging' : ''}`}
          style={
            barPos
              ? { left: barPos.x, top: barPos.y, bottom: 'auto', transform: 'none' }
              : undefined
          }
          onPointerDown={handleBarPointerDown}
          onPointerMove={handleBarPointerMove}
          onPointerUp={handleBarPointerUp}
          onPointerCancel={handleBarPointerUp}
          title="Arraste para mover a barra de gravação"
        >
          <span className="wap-call-drag-handle" aria-hidden="true">⋮⋮</span>
          <span className={`wap-call-dot ${callState.recording ? 'wap-call-dot-rec' : ''}`} />
          <span className="wap-call-text">
            {callState.recording
              ? `Gravando ${elapsed}${callState.recordedBytes && callState.recordedBytes > 0 ? ` • ${formatBytesCompact(callState.recordedBytes)}` : ''} • ${callState.hasRemoteAudio ? 'Remoto + Mic' : 'Mic'}`
              : callState.active
                ? `Chamada ativa${callState.contactName ? ` • ${callState.contactName}` : ''}`
                : 'Gravação de chamada'}
          </span>
          {!callState.recording && (callState.hasVideo || barPinned) && (
            <label className="wap-call-check">
              <input
                type="checkbox"
                checked={wantVideo}
                onChange={(e) => setWantVideo(e.target.checked)}
              />
              Vídeo
            </label>
          )}
          {callState.recording ? (
            <button className="wap-btn wap-btn-danger wap-btn-sm" onClick={handleStopRec}>
              ■ Parar e Salvar
            </button>
          ) : (
            <button
              className="wap-btn wap-btn-primary wap-btn-sm"
              onClick={handleStartRec}
              disabled={Boolean(encodingProgress?.active)}
            >
              {encodingProgress?.active ? 'Processando...' : '● Gravar'}
            </button>
          )}
          {!callState.recording && (
            <button
              type="button"
              className="wap-call-bar-dismiss"
              title="Ocultar barra flutuante"
              onClick={() => {
                if (barPinned) {
                  setBarPinned(false);
                } else {
                  setBarDismissedForCallAt(callState.startedAt ?? -1);
                }
              }}
            >
              ×
            </button>
          )}
        </div>
      )}

      {encodingProgress?.active && (
        <div className="wap-encode-bar" role="status" aria-live="polite">
          <div className="wap-encode-header">
            <span className="wap-encode-title">
              <span className="wap-encode-spinner" aria-hidden="true" />
              {encodingProgress.stage}
            </span>
            <span className="wap-encode-pct">{Math.round(encodingProgress.percent)}%</span>
          </div>
          <div className="wap-progress-track">
            <div
              className="wap-progress-fill"
              style={{ width: `${Math.max(2, Math.min(100, encodingProgress.percent))}%` }}
            />
          </div>
          {encodingProgress.detail && (
            <div className="wap-encode-detail">{encodingProgress.detail}</div>
          )}
        </div>
      )}

      {modal === 'onboarding' && (
        <GeminiOnboardingModal onClose={() => setModal(null)} onToast={pushToast} />
      )}
      {modal === 'ai' && (
        <AiAssistantModal
          chatInfo={chatInfo}
          onClose={() => setModal(null)}
          onToast={pushToast}
        />
      )}
      {modal === 'new_chat' && (
        <NewChatModal onClose={() => setModal(null)} onToast={pushToast} />
      )}
      {modal === 'quick_replies' && (
        <QuickRepliesModal onClose={() => setModal(null)} onToast={pushToast} />
      )}
      {modal === 'tasks' && (
        <TaskModal
          chatInfo={chatInfo}
          onClose={() => setModal(null)}
          onToast={pushToast}
        />
      )}
      {modal === 'save_contact' && (
        <SaveContactModal
          chatInfo={chatInfo}
          onClose={() => setModal(null)}
          onToast={pushToast}
        />
      )}
      {modal === 'chat_info' && (
        <ChatInfoDrawer
          chatInfo={chatInfo}
          onClose={() => setModal(null)}
          onOpenVault={() => setModal('vault')}
          onToast={pushToast}
        />
      )}
      {modal === 'vault' && (
        <DeletedVaultModal onClose={() => setModal(null)} onToast={pushToast} />
      )}
      {modal === 'call_recordings' && (
        <CallRecordingsModal
          callState={callState}
          encodingProgress={encodingProgress}
          wantVideo={wantVideo}
          onChangeWantVideo={setWantVideo}
          elapsed={elapsed}
          barPinned={barPinned}
          onTogglePinBar={() => {
            setBarDismissedForCallAt(null);
            setBarPinned((prev) => !prev);
          }}
          onStartRec={handleStartRec}
          onStopRec={handleStopRec}
          onClose={() => setModal(null)}
          onToast={pushToast}
        />
      )}
      {modal === 'settings' && (
        <SettingsDrawer
          onClose={() => setModal(null)}
          onOpenVault={() => setModal('vault')}
          onOpenCallRecordings={() => setModal('call_recordings')}
        />
      )}
    </>
  );
}
