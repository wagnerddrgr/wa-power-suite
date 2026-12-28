import { useState } from 'react';
import { sendRuntimeMessage } from '@shared/extApi';
import type { ActiveChatInfo, AiAssistAction } from '@shared/types';
import { getComposerText, insertTextIntoComposer } from '../../eventBus';

interface Props {
  chatInfo: ActiveChatInfo | null;
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

const PRESETS: Array<{ action: AiAssistAction; label: string }> = [
  { action: 'reply', label: 'Sugerir resposta' },
  { action: 'improve', label: 'Melhorar texto' },
  { action: 'formal', label: 'Tom formal' },
  { action: 'casual', label: 'Tom amigável' },
  { action: 'shorten', label: 'Encurtar' },
  { action: 'fix_grammar', label: 'Corrigir gramática' },
  { action: 'summarize', label: 'Resumir conversa' }
];

export function AiAssistantModal({ chatInfo, onClose, onToast }: Props) {
  const [draft, setDraft] = useState(() => getComposerText());
  const [customPrompt, setCustomPrompt] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runAction = async (action: AiAssistAction) => {
    setLoading(true);
    setError('');
    try {
      const res = await sendRuntimeMessage<{ ok: boolean; text?: string; error?: string }>({
        type: 'AI_ASSIST',
        action,
        draftText: draft,
        customPrompt,
        recentMessages: chatInfo?.recentMessages ?? []
      });
      if (!res?.ok) throw new Error(res?.error || 'Erro ao chamar IA.');
      setResult(res.text || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>✨ Assistente de IA {chatInfo?.name ? `• ${chatInfo.name}` : ''}</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-muted">
            {chatInfo?.recentMessages?.length
              ? `Usando contexto das últimas ${chatInfo.recentMessages.length} mensagens da conversa.`
              : 'Sem contexto recente carregado; você pode digitar um rascunho ou instrução abaixo.'}
          </div>

          <div className="wap-chips">
            {PRESETS.map((p) => (
              <button
                key={p.action}
                type="button"
                className="wap-chip"
                disabled={loading}
                onClick={() => runAction(p.action)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div>
            <label className="wap-label">Rascunho (opcional)</label>
            <textarea
              className="wap-textarea"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Cole ou escreva um rascunho..."
            />
          </div>

          <div>
            <label className="wap-label">Instrução personalizada</label>
            <div className="wap-row">
              <input
                className="wap-input"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Ex: Responda confirmando a reunião para terça às 15h"
              />
              <button
                className="wap-btn wap-btn-primary"
                disabled={loading || !customPrompt.trim()}
                onClick={() => runAction('custom')}
              >
                Gerar
              </button>
            </div>
          </div>

          {loading && <div className="wap-muted">⏳ Gerando resposta com IA...</div>}
          {error && <div className="wap-error">{error}</div>}
          {result && (
            <div>
              <label className="wap-label">Resultado sugerido</label>
              <div className="wap-output">{result}</div>
            </div>
          )}
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
          {result && (
            <>
              <button
                className="wap-btn wap-btn-secondary"
                onClick={() => {
                  navigator.clipboard.writeText(result).catch(() => {});
                  onToast('Copiado!', 'Texto copiado para a área de transferência.', 'success');
                }}
              >
                Copiar
              </button>
              <button
                className="wap-btn wap-btn-primary"
                onClick={() => {
                  insertTextIntoComposer(result);
                  onClose();
                }}
              >
                Inserir na conversa
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
