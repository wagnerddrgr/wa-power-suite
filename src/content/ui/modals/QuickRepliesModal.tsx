import { useEffect, useState } from 'react';
import { getQuickReplies, saveQuickReplies } from '@shared/storage';
import type { QuickReply } from '@shared/types';
import { waBridge } from '../../bridge';
import { insertTextIntoComposer } from '../../eventBus';

interface Props {
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function QuickRepliesModal({ onClose, onToast }: Props) {
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [body, setBody] = useState('');

  useEffect(() => {
    getQuickReplies().then(setReplies).catch(() => {});
  }, []);

  const filtered = replies.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.shortcut.toLowerCase().includes(q) ||
      r.body.toLowerCase().includes(q)
    );
  });

  const handleAdd = async () => {
    if (!title.trim() || !body.trim()) return;
    const item: QuickReply = {
      id: `qr-${Date.now()}`,
      title: title.trim(),
      shortcut: shortcut.trim() || `/${title.trim().toLowerCase().slice(0, 6)}`,
      body: body.trim(),
      createdAt: Date.now()
    };
    const next = [item, ...replies];
    setReplies(next);
    await saveQuickReplies(next);
    setTitle('');
    setShortcut('');
    setBody('');
    onToast('Resposta rápida salva', item.title, 'success');
  };

  const handleDelete = async (id: string) => {
    const next = replies.filter((r) => r.id !== id);
    setReplies(next);
    await saveQuickReplies(next);
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>⚡ Respostas Rápidas</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <input
            className="wap-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar resposta ou atalho (/oi)..."
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
            {filtered.map((r) => (
              <div key={r.id} className="wap-card">
                <div className="wap-row" style={{ justifyContent: 'space-between' }}>
                  <strong>{r.title}</strong>
                  <span className="wap-badge">{r.shortcut}</span>
                </div>
                <div className="wap-muted" style={{ whiteSpace: 'pre-wrap' }}>{r.body}</div>
                <div className="wap-row" style={{ justifyContent: 'flex-end' }}>
                  <button className="wap-btn wap-btn-danger wap-btn-sm" onClick={() => handleDelete(r.id)}>
                    Excluir
                  </button>
                  <button
                    className="wap-btn wap-btn-secondary wap-btn-sm"
                    onClick={() => {
                      insertTextIntoComposer(r.body);
                      onClose();
                    }}
                  >
                    Inserir
                  </button>
                  <button
                    className="wap-btn wap-btn-primary wap-btn-sm"
                    onClick={async () => {
                      await waBridge.sendTextToActiveChat(r.body);
                      onClose();
                    }}
                  >
                    Enviar
                  </button>
                </div>
              </div>
            ))}
            {filtered.length === 0 && <div className="wap-muted">Nenhuma resposta rápida encontrada.</div>}
          </div>

          <div className="wap-card">
            <strong style={{ fontSize: 13 }}>Criar nova resposta rápida</strong>
            <div className="wap-grid-2">
              <input
                className="wap-input"
                placeholder="Título"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <input
                className="wap-input"
                placeholder="Atalho (ex: /pix)"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
              />
            </div>
            <textarea
              className="wap-textarea"
              placeholder="Texto da mensagem..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              style={{ minHeight: 58 }}
            />
            <button className="wap-btn wap-btn-primary wap-btn-sm" onClick={handleAdd}>
              Salvar resposta
            </button>
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
