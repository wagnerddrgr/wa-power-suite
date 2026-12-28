import { Archive, EyeOff } from 'lucide-react';
import { sendRuntimeMessage } from '@shared/extApi';
import type { ExtensionSettings, PrivacySettings } from '@shared/types';
import { ToggleRow } from '../components/ToggleRow';

interface Props {
  settings: ExtensionSettings;
  onUpdate: (updater: (s: ExtensionSettings) => ExtensionSettings) => void;
  onOpenVault?: () => void;
}

const BLUR_KEYS: Array<keyof PrivacySettings> = [
  'blurContactNames',
  'blurContactPhotos',
  'blurRecentMessages',
  'blurConversationMessages',
  'blurMessageComposer'
];

export function PrivacyTab({ settings, onUpdate, onOpenVault }: Props) {
  const p = settings.privacy;
  const setFlag = (key: keyof PrivacySettings, val: boolean) => {
    onUpdate((s) => ({ ...s, privacy: { ...s.privacy, [key]: val } }));
  };

  const allBlurOn = BLUR_KEYS.every((k) => p[k]);
  const toggleAllBlur = () => {
    const next = !allBlurOn;
    onUpdate((s) => {
      const nextPrivacy = { ...s.privacy };
      for (const k of BLUR_KEYS) nextPrivacy[k] = next;
      return { ...s, privacy: nextPrivacy };
    });
  };

  const openVault = () => {
    if (onOpenVault) {
      onOpenVault();
      return;
    }
    sendRuntimeMessage({ type: 'RELAY_TO_WA_TAB', payload: { type: 'OPEN_VAULT_MODAL' } }).catch(
      () => {}
    );
  };

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <EyeOff className="w-3.5 h-3.5 text-wa-green" /> Desfoques de Privacidade
          </h2>
          <button
            type="button"
            onClick={toggleAllBlur}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-wa-green/10 text-wa-green-dark hover:bg-wa-green/20 transition"
          >
            {allBlurOn ? 'Desativar todos' : 'Ativar todos'}
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          <ToggleRow
            label="Desfocar os Nomes dos Contatos"
            description="Revela ao passar o mouse"
            checked={p.blurContactNames}
            onChange={(v) => setFlag('blurContactNames', v)}
          />
          <ToggleRow
            label="Desfocar as Fotos dos Contatos"
            checked={p.blurContactPhotos}
            onChange={(v) => setFlag('blurContactPhotos', v)}
          />
          <ToggleRow
            label="Desfocar as Mensagens Recentes"
            description="Oculta prévias na lista lateral"
            checked={p.blurRecentMessages}
            onChange={(v) => setFlag('blurRecentMessages', v)}
          />
          <ToggleRow
            label="Desfocar as Mensagens das Conversas"
            description="Texto, áudio, imagens e vídeos"
            checked={p.blurConversationMessages}
            onChange={(v) => setFlag('blurConversationMessages', v)}
          />
          <ToggleRow
            label="Desfocar o campo de composição"
            description="Revela ao focar ou passar o mouse"
            checked={p.blurMessageComposer}
            onChange={(v) => setFlag('blurMessageComposer', v)}
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Modo Invisível & Proteções
          </h2>
          <button
            type="button"
            onClick={openVault}
            className="text-[11px] font-semibold inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
          >
            <Archive className="w-3 h-3" /> Abrir cofre
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          <ToggleRow
            label="Recuperar mensagens apagadas pelo remetente"
            description="Salva textos, áudios/voz, imagens e vídeos no cofre local (enquanto a aba estiver aberta)"
            checked={p.recoverDeletedMessages}
            onChange={(v) => setFlag('recoverDeletedMessages', v)}
          />
          <ToggleRow
            label="Esconder status de digitação"
            checked={p.hideTypingStatus}
            onChange={(v) => setFlag('hideTypingStatus', v)}
          />
          <ToggleRow
            label="Esconder status de gravação"
            checked={p.hideRecordingStatus}
            onChange={(v) => setFlag('hideRecordingStatus', v)}
          />
          <ToggleRow
            label="Visualizar Status sem informar o usuário"
            checked={p.viewStatusSilently}
            onChange={(v) => setFlag('viewStatusSilently', v)}
          />
          <ToggleRow
            label="Reproduzir mensagens de áudio em privado"
            description="Não envia o tique azul de áudio reproduzido"
            checked={p.playAudioPrivately}
            onChange={(v) => setFlag('playAudioPrivately', v)}
          />
          <ToggleRow
            label="Desativar confirmações de leitura"
            description="Mantém o botão manual Marcar como lida funcionando"
            checked={p.disableReadReceipts}
            onChange={(v) => setFlag('disableReadReceipts', v)}
          />
          <ToggleRow
            label="Esconder Status Online (Modo Invisível)"
            checked={p.hideOnlineStatus}
            onChange={(v) => setFlag('hideOnlineStatus', v)}
          />
          <ToggleRow
            label="Desativar chamadas de áudio e vídeo"
            description="Oculta botões e bloqueia chamadas no WhatsApp Web"
            checked={p.disableCalls}
            onChange={(v) => setFlag('disableCalls', v)}
          />
          <ToggleRow
            label="Ocultar contagem de não lidas na aba"
            description='Remove "(N)" do título da aba do navegador'
            checked={p.hideTabUnreadCount}
            onChange={(v) => setFlag('hideTabUnreadCount', v)}
          />
        </div>
      </div>
    </div>
  );
}
