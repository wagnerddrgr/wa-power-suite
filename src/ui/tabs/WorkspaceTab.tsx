import { useEffect, useState } from 'react';
import { Archive, CheckSquare, Disc, Plus, Trash2 } from 'lucide-react';
import { sendRuntimeMessage } from '@shared/extApi';
import { getTasks, saveTasks } from '@shared/storage';
import type { TaskItem } from '@shared/types';

interface Props {
  onOpenVault?: () => void;
  onOpenCallRecordings?: () => void;
}

export function WorkspaceTab({ onOpenVault, onOpenCallRecordings }: Props = {}) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState('');
  const [dueLocal, setDueLocal] = useState('');

  useEffect(() => {
    getTasks().then(setTasks).catch(() => {});
  }, []);

  const addTask = async () => {
    if (!title.trim()) return;
    const dueAt = dueLocal ? new Date(dueLocal).getTime() : undefined;
    const task: TaskItem = {
      id: `task-${Date.now()}`,
      title: title.trim(),
      description: '',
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
    setDueLocal('');
  };

  const toggle = async (id: string) => {
    const next = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    setTasks(next);
    await saveTasks(next);
  };

  const remove = async (id: string) => {
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next);
    await saveTasks(next);
    sendRuntimeMessage({ type: 'CANCEL_TASK_ALARM', taskId: id }).catch(() => {});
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
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm flex items-center justify-between">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <Archive className="w-3.5 h-3.5 text-rose-500" /> Cofre de Mensagens Apagadas
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Visualize textos, áudios, imagens e vídeos recuperados na aba do WhatsApp Web.
          </p>
        </div>
        <button
          type="button"
          onClick={openVault}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
        >
          Abrir
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm flex items-center justify-between">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <Disc className="w-3.5 h-3.5 text-wa-green" /> Gravações de Chamadas
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Reproduza ou baixe gravações silenciosas de voz e vídeo salvas localmente.
          </p>
        </div>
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
          className="shrink-0 px-3 py-1.5 rounded-lg bg-wa-green text-white text-xs font-semibold hover:bg-wa-green-dark"
        >
          Abrir
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <CheckSquare className="w-3.5 h-3.5 text-wa-green" /> Tarefas ({tasks.filter((t) => !t.done).length} pendentes)
        </h2>

        <div className="space-y-1.5">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nova tarefa..."
            className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
          />
          <div className="flex gap-1.5">
            <input
              type="datetime-local"
              value={dueLocal}
              onChange={(e) => setDueLocal(e.target.value)}
              className="flex-1 text-xs px-2 py-1.5 rounded-lg border border-slate-300"
            />
            <button
              type="button"
              onClick={addTask}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-wa-green text-white text-xs font-semibold hover:bg-wa-green-dark"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </div>

        <div className="space-y-1.5 max-h-72 overflow-y-auto">
          {tasks.map((t) => (
            <div key={t.id} className="flex items-start justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200">
              <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={() => toggle(t.id)}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className={`text-xs font-medium ${t.done ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                    {t.title}
                  </div>
                  {(t.chatName || t.dueAt) && (
                    <div className="text-[10.5px] text-slate-500">
                      {t.chatName && `${t.chatName} `}
                      {t.dueAt && `• ⏰ ${new Date(t.dueAt).toLocaleString('pt-BR')}`}
                    </div>
                  )}
                </div>
              </label>
              <button onClick={() => remove(t.id)} className="text-rose-500 hover:text-rose-700">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {tasks.length === 0 && (
            <div className="text-xs text-slate-400 text-center py-4">Nenhuma tarefa cadastrada.</div>
          )}
        </div>
      </div>
    </div>
  );
}
