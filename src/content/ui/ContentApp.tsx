import { useCallback, useEffect, useState } from 'react';
import { formatCallDuration } from '@shared/mediaUtils';
import type { ActiveChatInfo, CallStatePayload } from '@shared/types';
import { onWaEvent, waBridge } from '../bridge';
import { onOverlay } from '../eventBus';
import { AiAssistantModal } from './modals/AiAssistantModal';
import { CallRecordingsModal } from './modals/CallRecordingsModal';
import { ChatInfoDrawer } from './modals/ChatInfoDrawer';
import { DeletedVaultModal } from './modals/DeletedVaultModal';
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
  | 'settings';

interface ToastItem {
  id: number;
  title: string;
  message?: string;
  tone: 'info' | 'success' | 'error';
}

export function ContentApp() {
  const [modal, setModal] = useState<ActiveModal>(null);
  const [chatInfo, setChatInfo] = useState<ActiveChatInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [callState, setCallState] = useState<CallStatePayload>({
    active: false,
    recording: false,
    hasVideo: false
  });
  const [wantVideo, setWantVideo] = useState(true);
  const [nowTick, setNowTick] = useState(Date.now());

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
    waBridge.getCallState().then(setCallState).catch(() => {});
    const offCall = onWaEvent<CallStatePayload>('call:state', (next) => {
      setCallState(next);
    });
    return offCall;
  }, []);

  useEffect(() => {
    if (!callState.recording) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [callState.recording]);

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
          setModal((prev) => (prev === 'settings' ? null : 'settings'));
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

      {(callState.active || callState.recording) && (
        <div className="wap-call-bar">
          <span className={`wap-call-dot ${callState.recording ? 'wap-call-dot-rec' : ''}`} />
          <span className="wap-call-text">
            {callState.recording
              ? `Gravando ${elapsed}`
              : `Chamada ativa${callState.contactName ? ` • ${callState.contactName}` : ''}`}
          </span>
          {!callState.recording && callState.hasVideo && (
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
            <button className="wap-btn wap-btn-primary wap-btn-sm" onClick={handleStartRec}>
              ● Gravar
            </button>
          )}
        </div>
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
        <CallRecordingsModal onClose={() => setModal(null)} onToast={pushToast} />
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
