import { useEffect, useState } from 'react';
import { parsePhoneCountry } from '@shared/countries';
import { getContactNotes, getTasks, saveContactNote } from '@shared/storage';
import { listDeletedMessages } from '@shared/vaultDb';
import type { ActiveChatInfo, DeletedMessageRecord, TaskItem } from '@shared/types';

interface Props {
  chatInfo: ActiveChatInfo | null;
  onClose: () => void;
  onOpenVault: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ChatInfoDrawer({ chatInfo, onClose, onOpenVault, onToast }: Props) {
  const [notes, setNotes] = useState('');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [deletedCount, setDeletedCount] = useState(0);
  const [deletedPreview, setDeletedPreview] = useState<DeletedMessageRecord[]>([]);

  useEffect(() => {
    if (!chatInfo?.id) return;
    getContactNotes().then((all) => setNotes(all[chatInfo.id]?.notes || ''));
    getTasks().then((all) => setTasks(all.filter((t) => t.chatId === chatInfo.id)));
    listDeletedMessages(chatInfo.id).then((list) => {
      setDeletedCount(list.length);
      setDeletedPreview(list.slice(0, 3));
    });
  }, [chatInfo?.id]);

  const parsed = chatInfo?.phone ? parsePhoneCountry(chatInfo.phone) : null;

  const saveNotes = async () => {
    if (!chatInfo?.id) return;
    await saveContactNote({
      chatId: chatInfo.id,
      name: chatInfo.name,
      phone: chatInfo.phone,
      notes,
      updatedAt: Date.now()
    });
    onToast('Anotações salvas', chatInfo.name, 'success');
  };

  return (
    <div className="wap-backdrop wap-backdrop-right" onClick={onClose}>
      <div className="wap-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>ℹ Informações da Conversa</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body" style={{ flex: 1 }}>
          {!chatInfo ? (
            <div className="wap-muted">Abra uma conversa para visualizar os detalhes.</div>
          ) : (
            <>
              <div className="wap-card">
                <strong style={{ fontSize: 15 }}>{chatInfo.name}</strong>
                <div className="wap-chips">
                  <span className="wap-badge">{chatInfo.isGroup ? 'Grupo' : 'Contato'}</span>
                  {!chatInfo.isGroup && (
                    <span className="wap-badge">
                      {chatInfo.isMyContact ? 'Salvo na agenda' : 'Não salvo'}
                    </span>
                  )}
                  {chatInfo.isPinned && <span className="wap-badge">Fixada</span>}
                  {chatInfo.unreadCount > 0 && (
                    <span className="wap-badge wap-badge-red">{chatInfo.unreadCount} não lidas</span>
                  )}
                </div>
                {parsed && parsed.normalized && (
                  <div className="wap-muted">
                    📞 {parsed.formatted} • {parsed.countryName} ({parsed.countryCode})
                  </div>
                )}
                {chatInfo.isGroup && chatInfo.participantCount !== undefined && (
                  <div className="wap-muted">👥 {chatInfo.participantCount} participantes</div>
                )}
                {chatInfo.description && <div className="wap-muted">{chatInfo.description}</div>}
                <div className="wap-muted" style={{ fontSize: 11, wordBreak: 'break-all' }}>
                  ID: {chatInfo.id}
                </div>
              </div>

              {chatInfo.labels.length > 0 && (
                <div className="wap-card">
                  <label className="wap-label">Etiquetas</label>
                  <div className="wap-chips">
                    {chatInfo.labels.map((l) => (
                      <span key={l} className="wap-badge">{l}</span>
                    ))}
                  </div>
                </div>
              )}

              <div className="wap-card">
                <label className="wap-label">Anotações privadas</label>
                <textarea
                  className="wap-textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Escreva notas sobre este contato/cliente..."
                />
                <button className="wap-btn wap-btn-primary wap-btn-sm" onClick={saveNotes}>
                  Salvar anotações
                </button>
              </div>

              <div className="wap-card">
                <label className="wap-label">Tarefas vinculadas ({tasks.length})</label>
                {tasks.length === 0 ? (
                  <div className="wap-muted">Nenhuma tarefa criada para esta conversa.</div>
                ) : (
                  tasks.map((t) => (
                    <div key={t.id} className="wap-muted" style={{ textDecoration: t.done ? 'line-through' : 'none' }}>
                      {t.done ? '✅' : '⬜'} {t.title}
                    </div>
                  ))
                )}
              </div>

              <div className="wap-card">
                <div className="wap-row" style={{ justifyContent: 'space-between' }}>
                  <label className="wap-label" style={{ margin: 0 }}>
                    Mensagens apagadas ({deletedCount})
                  </label>
                  <button className="wap-btn wap-btn-secondary wap-btn-sm" onClick={onOpenVault}>
                    Abrir cofre
                  </button>
                </div>
                {deletedPreview.map((d) => (
                  <div key={d.id} className="wap-muted">
                    <strong>[{d.type}]</strong> {d.body || d.caption || 'Mídia recuperada'}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
