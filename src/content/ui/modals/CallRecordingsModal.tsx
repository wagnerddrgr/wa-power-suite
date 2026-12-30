import { useEffect, useState } from 'react';
import { formatCallDuration } from '@shared/mediaUtils';
import {
  clearCallRecordings,
  deleteCallRecording,
  getCallRecordingBlob,
  listCallRecordings
} from '@shared/vaultDb';
import type {
  CallEncodingProgressPayload,
  CallRecordingRecord,
  CallStatePayload
} from '@shared/types';
import { onWaEvent } from '../../bridge';

interface Props {
  callState: CallStatePayload;
  encodingProgress: CallEncodingProgressPayload | null;
  wantVideo: boolean;
  onChangeWantVideo: (val: boolean) => void;
  elapsed: string;
  barPinned: boolean;
  onTogglePinBar: () => void;
  onStartRec: () => void;
  onStopRec: () => void;
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CallRecordingsModal({
  callState,
  encodingProgress,
  wantVideo,
  onChangeWantVideo,
  elapsed,
  barPinned,
  onTogglePinBar,
  onStartRec,
  onStopRec,
  onClose,
  onToast
}: Props) {
  const [items, setItems] = useState<CallRecordingRecord[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);

  useEffect(() => {
    const reload = () => {
      listCallRecordings().then(setItems).catch(() => {});
    };
    reload();
    return onWaEvent('call:recording_saved', () => {
      window.setTimeout(reload, 250);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (playingUrl) URL.revokeObjectURL(playingUrl);
    };
  }, [playingUrl]);

  const togglePlay = async (item: CallRecordingRecord) => {
    if (playingId === item.id) {
      if (playingUrl) URL.revokeObjectURL(playingUrl);
      setPlayingId(null);
      setPlayingUrl(null);
      return;
    }
    const blobRec = await getCallRecordingBlob(item.id).catch(() => undefined);
    if (!blobRec?.blob) {
      onToast('Arquivo não encontrado no cofre', 'Verifique sua pasta de Downloads.', 'error');
      return;
    }
    if (playingUrl) URL.revokeObjectURL(playingUrl);
    setPlayingUrl(URL.createObjectURL(blobRec.blob));
    setPlayingId(item.id);
  };

  const handleDownload = async (item: CallRecordingRecord) => {
    const blobRec = await getCallRecordingBlob(item.id).catch(() => undefined);
    if (!blobRec?.blob) {
      onToast('Arquivo não encontrado no cofre', 'Verifique sua pasta de Downloads.', 'error');
      return;
    }
    const url = URL.createObjectURL(blobRec.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleClear = async () => {
    await clearCallRecordings();
    if (playingUrl) URL.revokeObjectURL(playingUrl);
    setPlayingId(null);
    setPlayingUrl(null);
    setItems([]);
    onToast('Gravações removidas do cofre local', undefined, 'success');
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal wap-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>Gravações de Chamadas ({items.length})</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-info-banner">
            Gravação <strong>100% local, leve e silenciosa</strong> — nenhum aviso ou sinalização é enviado para a parte remota. Chamadas de voz são salvas em <strong>.mp3</strong> e chamadas de vídeo em <strong>.mp4</strong> (compatíveis com o WhatsApp). Arquivos grandes (&gt;40 MB) são baixados diretamente na sua pasta de Downloads.
          </div>

          {encodingProgress?.active && (
            <div className="wap-card" style={{ gap: 8 }}>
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

          <div className="wap-card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <strong>
                {callState.recording
                  ? `Gravando chamada (${elapsed}${callState.recordedBytes && callState.recordedBytes > 0 ? ` • ${formatBytes(callState.recordedBytes)}` : ''} • ${callState.hasRemoteAudio ? 'Remoto + Mic' : 'Mic'})`
                  : callState.active
                    ? `Chamada ativa${callState.contactName ? ` • ${callState.contactName}` : ''}`
                    : 'Controle manual sob demanda'}
              </strong>
              <div className="wap-muted" style={{ fontSize: 11.5 }}>
                {callState.recording
                  ? 'Clique em Parar e salvar para baixar e guardar no cofre.'
                  : callState.active
                    ? 'Você pode iniciar a gravação agora mesmo.'
                    : 'Inicie uma chamada ou fixe a barra flutuante móvel na tela.'}
              </div>
            </div>
            <div className="wap-row" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="wap-btn wap-btn-secondary wap-btn-sm"
                onClick={onTogglePinBar}
              >
                {barPinned ? 'Ocultar barra' : '📌 Barra flutuante'}
              </button>
              {!callState.recording && (
                <label className="wap-call-check">
                  <input
                    type="checkbox"
                    checked={wantVideo}
                    onChange={(e) => onChangeWantVideo(e.target.checked)}
                  />
                  Vídeo
                </label>
              )}
              {callState.recording ? (
                <button className="wap-btn wap-btn-danger wap-btn-sm" onClick={onStopRec}>
                  ■ Parar e salvar
                </button>
              ) : (
                <button
                  className="wap-btn wap-btn-primary wap-btn-sm"
                  onClick={onStartRec}
                  disabled={Boolean(encodingProgress?.active)}
                >
                  {encodingProgress?.active ? 'Processando...' : '● Gravar chamada agora'}
                </button>
              )}
            </div>
          </div>

          {items.length > 0 && (
            <div className="wap-row" style={{ justifyContent: 'flex-end' }}>
              <button className="wap-btn wap-btn-danger wap-btn-sm" onClick={handleClear}>
                Limpar cofre
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '55vh', overflowY: 'auto' }}>
            {items.map((item) => {
              const isPlaying = playingId === item.id;
              return (
                <div key={item.id} className="wap-card">
                  <div className="wap-row" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>{item.contactName}</strong>
                      <div className="wap-muted" style={{ fontSize: 11 }}>
                        {new Date(item.startedAt).toLocaleString('pt-BR')} • Duração:{' '}
                        {formatCallDuration(item.durationMs)} • {formatBytes(item.sizeBytes)}
                      </div>
                    </div>
                    <div className="wap-row">
                      <span className="wap-badge">{item.kind === 'video' ? 'Vídeo' : 'Voz'}</span>
                      <button
                        className="wap-btn wap-btn-danger wap-btn-sm"
                        onClick={async () => {
                          await deleteCallRecording(item.id);
                          setItems((prev) => prev.filter((x) => x.id !== item.id));
                          if (isPlaying) {
                            if (playingUrl) URL.revokeObjectURL(playingUrl);
                            setPlayingId(null);
                            setPlayingUrl(null);
                          }
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="wap-row">
                    <button
                      className="wap-btn wap-btn-primary wap-btn-sm"
                      onClick={() => togglePlay(item)}
                    >
                      {isPlaying ? 'Fechar player' : `▶ Reproduzir ${item.kind === 'video' ? 'vídeo' : 'áudio'}`}
                    </button>
                    <button
                      className="wap-btn wap-btn-secondary wap-btn-sm"
                      onClick={() => handleDownload(item)}
                    >
                      ⬇ Baixar
                    </button>
                  </div>
                  {isPlaying && playingUrl && (
                    item.kind === 'video' ? (
                      <video
                        src={playingUrl}
                        controls
                        autoPlay
                        style={{ maxWidth: '100%', maxHeight: 340, borderRadius: 8 }}
                      />
                    ) : (
                      <audio src={playingUrl} controls autoPlay style={{ width: '100%' }} />
                    )
                  )}
                </div>
              );
            })}
            {items.length === 0 && (
              <div className="wap-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                Nenhuma gravação salva ainda. Durante uma chamada de voz ou vídeo, use a barra flutuante para gravar.
              </div>
            )}
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
