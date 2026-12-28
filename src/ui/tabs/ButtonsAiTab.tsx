import { useEffect, useState } from 'react';
import { ExternalLink, Eye, EyeOff, Plus, Sparkles, Trash2 } from 'lucide-react';
import { getQuickReplies, saveQuickReplies } from '@shared/storage';
import type { ButtonsSettings, ExtensionSettings, QuickReply } from '@shared/types';
import { ToggleRow } from '../components/ToggleRow';

interface Props {
  settings: ExtensionSettings;
  onUpdate: (updater: (s: ExtensionSettings) => ExtensionSettings) => void;
}

const BUTTON_ITEMS: Array<{ key: keyof ButtonsSettings; label: string; desc?: string }> = [
  { key: 'likeButton', label: 'Botão de Curtir (👍)', desc: 'Ao lado do botão enviar no final do input' },
  { key: 'aiAssistantButton', label: 'Botão do Assistente de IA' },
  { key: 'pinChatButton', label: 'Botão de Fixar Conversa' },
  { key: 'newChatButton', label: 'Iniciar Nova Conversa (não contato)', desc: 'Topo da lista de chats' },
  { key: 'markReadUnreadButton', label: 'Marcar Conversa como Lida / Não Lida' },
  { key: 'transcribeAudioButton', label: 'Transcrever Mensagens de Áudio' },
  { key: 'translateMessageButton', label: 'Traduzir Mensagens', desc: 'No menu de contexto da mensagem (botão direito ou seta ▾)' },
  { key: 'downloadStatusButton', label: 'Baixar Status' },
  { key: 'quickRepliesButton', label: 'Botão de Respostas Rápidas' },
  { key: 'addTaskButton', label: 'Botão de Adicionar Tarefa' },
  { key: 'saveContactButton', label: 'Botão para Salvar Contato (vCard)' },
  { key: 'chatInfoButton', label: 'Botão de Informações da Conversa' }
];

export function ButtonsAiTab({ settings, onUpdate }: Props) {
  const b = settings.buttons;
  const ai = settings.ai;
  const [showKey, setShowKey] = useState(false);
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newShortcut, setNewShortcut] = useState('');
  const [newBody, setNewBody] = useState('');

  useEffect(() => {
    getQuickReplies().then(setReplies).catch(() => {});
  }, []);

  const setBtn = (key: keyof ButtonsSettings, val: boolean) => {
    onUpdate((s) => ({ ...s, buttons: { ...s.buttons, [key]: val } }));
  };

  const setAi = (patch: Partial<ExtensionSettings['ai']>) => {
    onUpdate((s) => ({ ...s, ai: { ...s.ai, ...patch } }));
  };

  const addReply = async () => {
    if (!newTitle.trim() || !newBody.trim()) return;
    const item: QuickReply = {
      id: `qr-${Date.now()}`,
      title: newTitle.trim(),
      shortcut: newShortcut.trim() || `/${newTitle.trim().toLowerCase().slice(0, 6)}`,
      body: newBody.trim(),
      createdAt: Date.now()
    };
    const next = [item, ...replies];
    setReplies(next);
    await saveQuickReplies(next);
    setNewTitle('');
    setNewShortcut('');
    setNewBody('');
  };

  const removeReply = async (id: string) => {
    const next = replies.filter((r) => r.id !== id);
    setReplies(next);
    await saveQuickReplies(next);
  };

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
          Botões Adicionais no WhatsApp Web (12)
        </h2>
        <div className="divide-y divide-slate-100">
          {BUTTON_ITEMS.map((item) => (
            <ToggleRow
              key={item.key}
              label={item.label}
              description={item.desc}
              checked={b[item.key]}
              onChange={(v) => setBtn(item.key, v)}
            />
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-wa-green" /> IA, Transcrição & Tradução (BYOK)
        </h2>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Provedor de IA</label>
            <select
              value={ai.provider}
              onChange={(e) => setAi({ provider: e.target.value === 'openai' ? 'openai' : 'gemini' })}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI (GPT + Whisper)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Modelo</label>
            <input
              type="text"
              value={ai.provider === 'gemini' ? ai.geminiModel : ai.openaiModel}
              onChange={(e) =>
                ai.provider === 'gemini'
                  ? setAi({ geminiModel: e.target.value })
                  : setAi({ openaiModel: e.target.value })
              }
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-[11px] font-semibold text-slate-600">
              API Key ({ai.provider === 'gemini' ? 'Google Gemini' : 'OpenAI'})
            </label>
            <a
              href={
                ai.provider === 'gemini'
                  ? 'https://aistudio.google.com/apikey'
                  : 'https://platform.openai.com/api-keys'
              }
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-wa-green hover:underline"
            >
              {ai.provider === 'gemini' ? 'Criar chave no AI Studio' : 'Criar chave na OpenAI'}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="flex gap-1.5">
            <input
              type={showKey ? 'text' : 'password'}
              value={ai.provider === 'gemini' ? ai.geminiApiKey : ai.openaiApiKey}
              onChange={(e) =>
                ai.provider === 'gemini'
                  ? setAi({ geminiApiKey: e.target.value })
                  : setAi({ openaiApiKey: e.target.value })
              }
              placeholder={ai.provider === 'gemini' ? 'AIza...' : 'sk-...'}
              className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100"
              title="Mostrar/Ocultar chave"
            >
              {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Motor de tradução</label>
            <select
              value={ai.translationEngine}
              onChange={(e) =>
                setAi({ translationEngine: e.target.value === 'ai' ? 'ai' : 'google_free' })
              }
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="google_free">Google Translate (Gratuito)</option>
              <option value="ai">Usar IA configurada</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Idioma alvo</label>
            <select
              value={ai.translationTargetLang}
              onChange={(e) => setAi({ translationTargetLang: e.target.value })}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="pt-BR">Português (BR)</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
              <option value="fr">Francês</option>
              <option value="de">Alemão</option>
              <option value="it">Italiano</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Prompt de sistema</label>
          <textarea
            rows={2}
            value={ai.customSystemPrompt}
            onChange={(e) => setAi({ customSystemPrompt: e.target.value })}
            className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 resize-y"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Respostas Rápidas ({replies.length})
        </h2>
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {replies.map((r) => (
            <div key={r.id} className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">{r.title}</span>
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-wa-green/10 text-wa-green-dark font-mono text-[10px]">
                    {r.shortcut}
                  </span>
                  <button onClick={() => removeReply(r.id)} className="text-rose-500 hover:text-rose-700">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-slate-600 mt-0.5 line-clamp-2">{r.body}</div>
            </div>
          ))}
        </div>
        <div className="pt-1 border-t border-slate-100 space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <input
              placeholder="Título"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="text-xs px-2 py-1.5 rounded-lg border border-slate-300"
            />
            <input
              placeholder="Atalho (/pix)"
              value={newShortcut}
              onChange={(e) => setNewShortcut(e.target.value)}
              className="text-xs px-2 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <textarea
            rows={2}
            placeholder="Texto da resposta rápida..."
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-300"
          />
          <button
            type="button"
            onClick={addReply}
            className="w-full inline-flex items-center justify-center gap-1 text-xs font-semibold py-1.5 rounded-lg bg-wa-green text-white hover:bg-wa-green-dark"
          >
            <Plus className="w-3.5 h-3.5" /> Adicionar resposta rápida
          </button>
        </div>
      </div>
    </div>
  );
}
