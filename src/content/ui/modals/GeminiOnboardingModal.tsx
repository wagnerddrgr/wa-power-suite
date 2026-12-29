import { useEffect, useState } from 'react';
import { patchSettings, setOnboardingCompleted } from '@shared/storage';

interface Props {
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function GeminiOnboardingModal({ onClose, onToast }: Props) {
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSkip = async () => {
    await setOnboardingCompleted(true).catch(() => {});
    onClose();
    onToast(
      'Configuração adiada',
      'Você pode adicionar a chave depois em ⚡ WA → Botões & IA.',
      'info'
    );
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        void handleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await handleSkip();
      return;
    }
    setSaving(true);
    try {
      await patchSettings((s) => ({
        ...s,
        ai: {
          ...s.ai,
          provider: 'gemini',
          geminiApiKey: trimmed
        }
      }));
      await setOnboardingCompleted(true);
      onClose();
      onToast(
        'Gemini configurado!',
        'Assistente de IA e Transcrição de Áudios prontos para uso.',
        'success'
      );
    } catch (err) {
      onToast(
        'Erro ao salvar chave',
        err instanceof Error ? err.message : String(err),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="wap-backdrop" onClick={() => void handleSkip()}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>Bem-vindo ao WA Power Suite ⚡</h3>
          <button className="wap-close" onClick={() => void handleSkip()}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-info-banner">
            Configure uma <strong>chave gratuita do Google Gemini</strong> para liberar agora mesmo o{' '}
            <strong>Assistente de IA</strong> e a <strong>Transcrição de Áudios</strong>. (A tradução de mensagens já funciona gratuitamente sem precisar de chave.)
          </div>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="wap-btn wap-btn-secondary"
            style={{ textDecoration: 'none', width: '100%' }}
          >
            🔑 Criar chave gratuita no Google AI Studio ↗
          </a>

          <div>
            <label className="wap-label" htmlFor="wap-onboarding-gemini-key">
              Chave de API do Google Gemini
            </label>
            <div className="wap-row">
              <input
                id="wap-onboarding-gemini-key"
                className="wap-input"
                type={showKey ? 'text' : 'password'}
                placeholder="AIza..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && apiKey.trim()) {
                    void handleSave();
                  }
                }}
              />
              <button
                type="button"
                className="wap-btn wap-btn-secondary wap-btn-sm"
                onClick={() => setShowKey((prev) => !prev)}
                style={{ whiteSpace: 'nowrap' }}
              >
                {showKey ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            <div className="wap-muted" style={{ fontSize: 11, marginTop: 4 }}>
              Sua chave fica salva apenas localmente no seu navegador.
            </div>
          </div>
        </div>
        <div className="wap-footer">
          <button
            type="button"
            className="wap-btn wap-btn-secondary"
            onClick={() => void handleSkip()}
            disabled={saving}
          >
            Configurar depois
          </button>
          <button
            type="button"
            className="wap-btn wap-btn-primary"
            onClick={() => void handleSave()}
            disabled={saving || !apiKey.trim()}
          >
            {saving ? 'Salvando...' : 'Salvar e ativar IA'}
          </button>
        </div>
      </div>
    </div>
  );
}
