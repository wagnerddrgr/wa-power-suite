import { useEffect, useState } from 'react';
import { sendRuntimeMessage } from '@shared/extApi';
import { getTasks, saveTasks } from '@shared/storage';
import type { ActiveChatInfo, TaskItem } from '@shared/types';

interface Props {
  chatInfo: ActiveChatInfo | null;
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function TaskModal({ chatInfo, onClose, onToast }: Props) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueLocal, setDueLocal] = useState('');

  useEffect(() => {
    getTasks().then(setTasks).catch(() => {});
  }, []);

  const chatTasks = chatInfo ? tasks.filter((t) => t.chatId === chatInfo.id) : tasks;

  const handleAdd = async () => {
    if (!title.trim()) return;
    const dueAt = dueLocal ? new Date(dueLocal).getTime() : undefined;
    const task: TaskItem = {
      id: `task-${Date.now()}`,
      title: title.trim(),
      description: description.trim(),
      chatId: chatInfo?.id,
      chatName: chatInfo?.name,
      dueAt: dueAt && Number.isFinite(dueAt) ? dueAt : undefined,
      done: false,
      createdAt: Date.now()
    };
    const next = [task, ...tasks];
    setTasks(next);
    await saveTasks(next);
    if (task.dueAt) {
      sendRuntimeMessage({ type: 'SCHEDULE_TASK_ALARM', task }).catch(() => {});
    }
    setTitle('');
    setDescription('');
    setDueLocal('');
    onToast('Tarefa adicionada', task.title, 'success');
  };

  const toggleDone = async (id: string) => {
    const next = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    setTasks(next);
    await saveTasks(next);
  };

  const removeTask = async (id: string) => {
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next);
    await saveTasks(next);
    sendRuntimeMessage({ type: 'CANCEL_TASK_ALARM', taskId: id }).catch(() => {});
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>☑ Tarefas {chatInfo?.name ? `• ${chatInfo.name}` : ''}</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-card">
            <label className="wap-label">Nova tarefa</label>
            <input
              className="wap-input"
              placeholder="Ex: Enviar proposta comercial"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              className="wap-textarea"
              placeholder="Detalhes (opcional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{ minHeight: 54 }}
            />
            <div>
              <label className="wap-label">Lembrete (data e hora - opcional)</label>
              <input
                type="datetime-local"
                className="wap-input"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
              />
            </div>
            <button className="wap-btn wap-btn-primary wap-btn-sm" onClick={handleAdd}>
              Adicionar Tarefa
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 230, overflowY: 'auto' }}>
            {chatTasks.map((t) => (
              <div key={t.id} className="wap-card">
                <div className="wap-row" style={{ justifyContent: 'space-between' }}>
                  <label className="wap-row" style={{ cursor: 'pointer', flex: 1 }}>
                    <input type="checkbox" checked={t.done} onChange={() => toggleDone(t.id)} />
                    <span style={{ textDecoration: t.done ? 'line-through' : 'none', fontWeight: 600 }}>
                      {t.title}
                    </span>
                  </label>
                  <button className="wap-btn wap-btn-danger wap-btn-sm" onClick={() => removeTask(t.id)}>
                    ×
                  </button>
                </div>
                {t.description && <div className="wap-muted">{t.description}</div>}
                {t.dueAt && (
                  <div className="wap-muted">⏰ {new Date(t.dueAt).toLocaleString('pt-BR')}</div>
                )}
              </div>
            ))}
            {chatTasks.length === 0 && <div className="wap-muted">Nenhuma tarefa vinculada a esta conversa.</div>}
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
