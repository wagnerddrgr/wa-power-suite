import { useEffect, useState } from 'react';
import { Bell, Disc, Image as ImageIcon, Trash2 } from 'lucide-react';
import { sendRuntimeMessage } from '@shared/extApi';
import { clearActivityLog, getActivityLog } from '@shared/storage';
import type { ActivityLogEntry, ExtensionSettings } from '@shared/types';
import { ToggleRow } from '../components/ToggleRow';

interface Props {
  settings: ExtensionSettings;
  onUpdate: (updater: (s: ExtensionSettings) => ExtensionSettings) => void;
  onOpenCallRecordings?: () => void;
}

export function CustomizationTab({ settings, onUpdate, onOpenCallRecordings }: Props) {
  const c = settings.customization;
  const wp = c.wallpaper;
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [urlInput, setUrlInput] = useState(wp.sourceType === 'url' ? wp.url : '');
  const [uploadStatus, setUploadStatus] = useState('');

  useEffect(() => {
    getActivityLog().then(setLogs).catch(() => {});
  }, []);

  const setCustom = <K extends keyof ExtensionSettings['customization']>(
    key: K,
    val: ExtensionSettings['customization'][K]
  ) => {
    onUpdate((s) => ({ ...s, customization: { ...s.customization, [key]: val } }));
  };

  const setWallpaper = (patch: Partial<ExtensionSettings['customization']['wallpaper']>) => {
    onUpdate((s) => ({
      ...s,
      customization: {
        ...s.customization,
        wallpaper: { ...s.customization.wallpaper, ...patch }
      }
    }));
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setUploadStatus('Imagem muito grande (máximo 4 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      setUploadStatus('Aplicando imagem...');
      setWallpaper({ enabled: true, sourceType: 'upload', url: '' });
      try {
        await sendRuntimeMessage({
          type: 'RELAY_TO_WA_TAB',
          payload: { type: 'SAVE_WALLPAPER_DATA_URL', dataUrl, mimeType: file.type }
        });
        setUploadStatus(`Papel de parede "${file.name}" salvo na aba do WhatsApp Web.`);
      } catch {
        setUploadStatus('Abra a aba do WhatsApp Web para aplicar o arquivo local.');
      }
    };
    reader.readAsDataURL(file);
  };

  const clearWallpaper = () => {
    setUrlInput('');
    setUploadStatus('');
    setWallpaper({ enabled: false, sourceType: 'none', url: '' });
  };

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
          <Bell className="w-3.5 h-3.5 text-wa-green" /> Notificações & Comportamento
        </h2>
        <div className="divide-y divide-slate-100">
          <ToggleRow
            label="Notificar sobre atividades online"
            description="Alerta quando contatos ficam online"
            checked={c.notifyOnlineActivity}
            onChange={(v) => setCustom('notifyOnlineActivity', v)}
          />
          <ToggleRow
            label="Notificar sobre digitação e gravação"
            description="Alerta quando alguém está digitando ou gravando áudio"
            checked={c.notifyTypingRecording}
            onChange={(v) => setCustom('notifyTypingRecording', v)}
          />
          <ToggleRow
            label="Som nas notificações"
            checked={c.notificationSound}
            onChange={(v) => setCustom('notificationSound', v)}
          />
          <ToggleRow
            label="Evitar pulos na lista de conversas ao enviar"
            description="Mantém a rolagem da barra lateral estável após enviar mensagem"
            checked={c.preventChatListJump}
            onChange={(v) => setCustom('preventChatListJump', v)}
          />
          <ToggleRow
            label="Manter resultados da busca ao responder"
            description="Restaura automaticamente a busca se o WhatsApp limpar após o envio"
            checked={c.keepSearchResultsOnReply}
            onChange={(v) => setCustom('keepSearchResultsOnReply', v)}
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-wa-green" /> Imagem de Fundo da Conversa
          </h2>
          {wp.enabled && (
            <button
              type="button"
              onClick={clearWallpaper}
              className="text-[11px] font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Remover
            </button>
          )}
        </div>

        <ToggleRow
          label="Ativar papel de parede personalizado"
          checked={wp.enabled}
          onChange={(v) => setWallpaper({ enabled: v })}
        />

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            Enviar imagem local (salva no IndexedDB da aba)
          </label>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => handleFileUpload(e.target.files?.[0])}
            className="block w-full text-xs text-slate-600 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-wa-green/10 file:text-wa-green-dark hover:file:bg-wa-green/20"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            Ou informe uma URL de imagem
          </label>
          <div className="flex gap-1.5">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://exemplo.com/fundo.jpg"
              className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 focus:outline-none focus:border-wa-green"
            />
            <button
              type="button"
              onClick={() =>
                setWallpaper({
                  enabled: true,
                  sourceType: 'url',
                  url: urlInput.trim()
                })
              }
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-wa-green text-white hover:bg-wa-green-dark"
            >
              Aplicar
            </button>
          </div>
        </div>

        {uploadStatus && <div className="text-[11px] text-wa-green-dark">{uploadStatus}</div>}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Opacidade: {Math.round((wp.opacity ?? 0.35) * 100)}%
            </label>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={wp.opacity ?? 0.35}
              onChange={(e) => setWallpaper({ opacity: Number(e.target.value) })}
              className="w-full accent-wa-green"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Desfoque: {wp.blur ?? 0}px
            </label>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={wp.blur ?? 0}
              onChange={(e) => setWallpaper({ blur: Number(e.target.value) })}
              className="w-full accent-wa-green"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ajuste</label>
          <select
            value={wp.fit}
            onChange={(e) => setWallpaper({ fit: e.target.value === 'contain' ? 'contain' : 'cover' })}
            className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="cover">Preencher (cover)</option>
            <option value="contain">Ajustar inteira (contain)</option>
          </select>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Disc className="w-3.5 h-3.5 text-rose-500" /> Gravação de Chamadas (Silenciosa)
          </h2>
          <button
            type="button"
            onClick={() => {
              if (onOpenCallRecordings) {
                onOpenCallRecordings();
                return;
              }
              sendRuntimeMessage({
                type: 'RELAY_TO_WA_TAB',
                payload: { type: 'OPEN_CALL_RECORDINGS_MODAL' }
              }).catch(() => {});
            }}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
          >
            Gravações
          </button>
        </div>
        {settings.privacy.disableCalls && (
          <div className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 rounded-lg p-2 mb-2">
            Atenção: a opção <strong>Desativar chamadas de áudio e vídeo</strong> está ativa na aba Privacidade.
          </div>
        )}
        <div className="divide-y divide-slate-100">
          <ToggleRow
            label="Habilitar gravador de chamadas"
            description="Grava áudio/vídeo localmente sem nenhum aviso para a parte remota"
            checked={settings.callRecording.enabled}
            onChange={(v) =>
              onUpdate((s) => ({ ...s, callRecording: { ...s.callRecording, enabled: v } }))
            }
          />
          <ToggleRow
            label="Gravar automaticamente ao iniciar chamada"
            description="Desligado = gravar sob demanda pela barra flutuante durante a chamada"
            checked={settings.callRecording.autoRecord}
            onChange={(v) =>
              onUpdate((s) => ({ ...s, callRecording: { ...s.callRecording, autoRecord: v } }))
            }
          />
          <ToggleRow
            label="Incluir vídeo em chamadas de vídeo"
            description="Combina câmera remota + sua câmera (PiP) quando disponível"
            checked={settings.callRecording.recordVideo}
            onChange={(v) =>
              onUpdate((s) => ({ ...s, callRecording: { ...s.callRecording, recordVideo: v } }))
            }
          />
          <ToggleRow
            label="Baixar arquivo automaticamente ao encerrar"
            description="Salva o arquivo .mp3 (voz) ou .mp4 (vídeo) em Downloads e também no cofre local"
            checked={settings.callRecording.autoDownloadOnEnd}
            onChange={(v) =>
              onUpdate((s) => ({ ...s, callRecording: { ...s.callRecording, autoDownloadOnEnd: v } }))
            }
          />
          <div className="py-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Desempenho / qualidade do vídeo
            </label>
            <select
              className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white text-slate-800"
              value={settings.callRecording.videoQuality ?? 'auto'}
              onChange={(e) =>
                onUpdate((s) => ({
                  ...s,
                  callRecording: {
                    ...s.callRecording,
                    videoQuality: e.target.value as 'auto' | 'ultra_eco' | 'eco' | 'standard'
                  }
                }))
              }
            >
              <option value="auto">Automático (Econômico em PCs até 8 threads, ex.: Core i3)</option>
              <option value="ultra_eco">Ultra Econômico — 288p 8 FPS (máxima leveza de CPU)</option>
              <option value="eco">Econômico — 360p 10 FPS (baixo uso de CPU)</option>
              <option value="standard">Padrão — 540p 15 FPS (maior nitidez)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Atividades Recentes ({logs.length})
          </h2>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await clearActivityLog();
                setLogs([]);
              }}
              className="text-[11px] text-rose-600 hover:underline"
            >
              Limpar
            </button>
          )}
        </div>
        <div className="space-y-1 max-h-36 overflow-y-auto">
          {logs.slice(0, 20).map((l) => (
            <div key={l.id} className="text-[11.5px] flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
              <span className="truncate pr-2">
                <strong>{l.name}</strong>{' '}
                {l.kind === 'online'
                  ? 'ficou online'
                  : l.kind === 'recording'
                    ? 'gravando áudio'
                    : 'digitando'}
              </span>
              <span className="text-slate-400 shrink-0">
                {new Date(l.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}
          {logs.length === 0 && (
            <div className="text-[11.5px] text-slate-400">Nenhuma atividade registrada ainda.</div>
          )}
        </div>
      </div>
    </div>
  );
}
