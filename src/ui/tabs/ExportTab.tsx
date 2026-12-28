import { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { sendRuntimeMessage } from '@shared/extApi';
import {
  buildExportDataset,
  downloadExportArtifact,
  generateExportArtifact,
  getAvailableCountries
} from '@shared/export';
import type {
  ExportCategory,
  ExportFormat,
  ExportMode,
  WaExportSnapshot
} from '@shared/types';

const CATEGORIES: Array<{ id: ExportCategory; label: string }> = [
  { id: 'contacts', label: 'Contatos' },
  { id: 'groups', label: 'Grupos' },
  { id: 'labels', label: 'Etiquetas' },
  { id: 'countries', label: 'Países' },
  { id: 'messages', label: 'Mensagens' }
];

export function ExportTab() {
  const [snapshot, setSnapshot] = useState<WaExportSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const [category, setCategory] = useState<ExportCategory>('contacts');
  const [contactMode, setContactMode] = useState<ExportMode>('contacts_all');
  const [groupMode, setGroupMode] = useState<ExportMode>('groups_info');
  const [countryMode, setCountryMode] = useState<ExportMode>('countries_all');
  const [format, setFormat] = useState<ExportFormat>('xlsx');

  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupSearch, setGroupSearch] = useState('');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [selectedDdis, setSelectedDdis] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [chatId, setChatId] = useState('');

  const loadSnapshot = async () => {
    setLoading(true);
    setError('');
    setStatus('');
    try {
      const res = await sendRuntimeMessage<{
        ok: boolean;
        snapshot?: WaExportSnapshot;
        error?: string;
      }>({
        type: 'RELAY_TO_WA_TAB',
        payload: { type: 'GET_EXPORT_SNAPSHOT' }
      });
      if (!res?.ok || !res.snapshot) {
        throw new Error(res?.error || 'Não foi possível ler dados do WhatsApp Web.');
      }
      setSnapshot(res.snapshot);
      setStatus(`Dados carregados (${res.snapshot.source}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const activeMode: ExportMode =
    category === 'contacts'
      ? contactMode
      : category === 'groups'
        ? groupMode
        : category === 'labels'
          ? 'labels_selected'
          : category === 'countries'
            ? countryMode
            : 'messages_period';

  const countries = useMemo(() => (snapshot ? getAvailableCountries(snapshot) : []), [snapshot]);

  const filteredGroups = useMemo(() => {
    if (!snapshot) return [];
    const q = groupSearch.trim().toLowerCase();
    return snapshot.groups.filter((g) => !q || g.subject.toLowerCase().includes(q));
  }, [snapshot, groupSearch]);

  const previewCount = useMemo(() => {
    if (!snapshot) return 0;
    return buildExportDataset(snapshot, {
      mode: activeMode,
      format,
      selectedGroupIds,
      selectedLabelIds,
      selectedDdis,
      startDate,
      endDate,
      chatId
    }).rows.length;
  }, [snapshot, activeMode, format, selectedGroupIds, selectedLabelIds, selectedDdis, startDate, endDate, chatId]);

  const toggleInList = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleExport = () => {
    if (!snapshot) {
      setError('Carregue os dados do WhatsApp Web primeiro.');
      return;
    }
    const artifact = generateExportArtifact(snapshot, {
      mode: activeMode,
      format,
      selectedGroupIds,
      selectedLabelIds,
      selectedDdis,
      startDate,
      endDate,
      chatId
    });
    downloadExportArtifact(artifact);
    setStatus(`Exportado: ${artifact.filename} (${artifact.dataset.rows.length} linhas)`);
  };

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2">
        <button
          type="button"
          onClick={loadSnapshot}
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-wa-green text-white text-xs font-semibold hover:bg-wa-green-dark disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Carregando dados do WhatsApp Web...' : 'Carregar dados do WhatsApp Web'}
        </button>

        {snapshot && (
          <div className="grid grid-cols-5 gap-1 text-center pt-1">
            <div className="bg-slate-50 rounded-md py-1">
              <div className="text-xs font-bold text-slate-800">{snapshot.contacts.length}</div>
              <div className="text-[10px] text-slate-500">Contatos</div>
            </div>
            <div className="bg-slate-50 rounded-md py-1">
              <div className="text-xs font-bold text-slate-800">{snapshot.groups.length}</div>
              <div className="text-[10px] text-slate-500">Grupos</div>
            </div>
            <div className="bg-slate-50 rounded-md py-1">
              <div className="text-xs font-bold text-slate-800">{snapshot.labels.length}</div>
              <div className="text-[10px] text-slate-500">Etiquetas</div>
            </div>
            <div className="bg-slate-50 rounded-md py-1">
              <div className="text-xs font-bold text-slate-800">{countries.length}</div>
              <div className="text-[10px] text-slate-500">Países</div>
            </div>
            <div className="bg-slate-50 rounded-md py-1">
              <div className="text-xs font-bold text-slate-800">{snapshot.messages.length}</div>
              <div className="text-[10px] text-slate-500">Msgs</div>
            </div>
          </div>
        )}
        {error && <div className="text-[11.5px] bg-rose-50 text-rose-700 p-2 rounded-lg">{error}</div>}
        {status && <div className="text-[11.5px] bg-emerald-50 text-emerald-800 p-2 rounded-lg">{status}</div>}
      </div>

      <div className="flex gap-1 overflow-x-auto pb-0.5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold shrink-0 transition ${
              category === cat.id
                ? 'bg-wa-green text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5 text-xs">
        {category === 'contacts' && (
          <div className="space-y-1.5">
            {[
              { id: 'contacts_all', label: 'Todos os números de contato' },
              { id: 'contacts_with_chat', label: 'Todos os números de contato com conversa' },
              { id: 'contacts_unsaved_with_chat', label: 'Todos os números não salvos com conversa' }
            ].map((opt) => (
              <label key={opt.id} className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input
                  type="radio"
                  name="contactMode"
                  checked={contactMode === opt.id}
                  onChange={() => setContactMode(opt.id as ExportMode)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        )}

        {category === 'groups' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setGroupMode('groups_info')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold ${
                  groupMode === 'groups_info' ? 'bg-wa-green/10 border-wa-green text-wa-green-dark' : 'border-slate-200'
                }`}
              >
                Info dos grupos
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('groups_members')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold ${
                  groupMode === 'groups_members' ? 'bg-wa-green/10 border-wa-green text-wa-green-dark' : 'border-slate-200'
                }`}
              >
                Membros dos grupos
              </button>
            </div>
            <input
              placeholder="Filtrar grupos..."
              value={groupSearch}
              onChange={(e) => setGroupSearch(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
            <div className="max-h-40 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-1.5">
              {filteredGroups.map((g) => (
                <label key={g.id} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedGroupIds.includes(g.id)}
                      onChange={() => toggleInList(selectedGroupIds, g.id, setSelectedGroupIds)}
                    />
                    <span className="truncate">{g.subject}</span>
                  </span>
                  <span className="text-[10px] text-slate-400 shrink-0">{g.memberCount || g.members.length}</span>
                </label>
              ))}
              {filteredGroups.length === 0 && (
                <div className="text-slate-400 text-center py-2">
                  {snapshot ? 'Nenhum grupo encontrado.' : 'Carregue os dados primeiro.'}
                </div>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              {selectedGroupIds.length === 0
                ? 'Nenhum selecionado = exporta todos os grupos.'
                : `${selectedGroupIds.length} grupo(s) selecionado(s).`}
            </div>
          </div>
        )}

        {category === 'labels' && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-500">
              Exporta apenas conversas e contatos com a(s) etiqueta(s) selecionada(s):
            </div>
            <div className="max-h-44 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-1.5">
              {(snapshot?.labels || []).map((l) => (
                <label key={l.id} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedLabelIds.includes(l.id)}
                      onChange={() => toggleInList(selectedLabelIds, l.id, setSelectedLabelIds)}
                    />
                    <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: l.color || '#00a884' }} />
                    <span>{l.name}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">{l.chatIds.length}</span>
                </label>
              ))}
              {(!snapshot || snapshot.labels.length === 0) && (
                <div className="text-slate-400 text-center py-2">
                  {snapshot ? 'Nenhuma etiqueta encontrada (WhatsApp Business).' : 'Carregue os dados primeiro.'}
                </div>
              )}
            </div>
          </div>
        )}

        {category === 'countries' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setCountryMode('countries_all')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold ${
                  countryMode === 'countries_all' ? 'bg-wa-green/10 border-wa-green text-wa-green-dark' : 'border-slate-200'
                }`}
              >
                Todos os países
              </button>
              <button
                type="button"
                onClick={() => setCountryMode('countries_selected')}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold ${
                  countryMode === 'countries_selected' ? 'bg-wa-green/10 border-wa-green text-wa-green-dark' : 'border-slate-200'
                }`}
              >
                Países selecionados
              </button>
            </div>
            {countryMode === 'countries_selected' && (
              <div className="max-h-40 overflow-y-auto space-y-1 border border-slate-100 rounded-lg p-1.5">
                {countries.map((c) => (
                  <label key={c.ddi} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedDdis.includes(c.ddi)}
                        onChange={() => toggleInList(selectedDdis, c.ddi, setSelectedDdis)}
                      />
                      <span>+{c.ddi} {c.name}</span>
                    </span>
                    <span className="text-[10px] text-slate-400">{c.count}</span>
                  </label>
                ))}
                {countries.length === 0 && (
                  <div className="text-slate-400 text-center py-2">Carregue os dados primeiro.</div>
                )}
              </div>
            )}
          </div>
        )}

        {category === 'messages' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data inicial</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data final</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Conversa</label>
              <select
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Todas as conversas</option>
                {(snapshot?.chats || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(['csv', 'xlsx', 'json'] as ExportFormat[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFormat(f)}
                className={`px-2.5 py-1 rounded text-[11px] font-bold uppercase ${
                  format === f ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">{previewCount} registro(s)</span>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={!snapshot || previewCount === 0}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-wa-green-dark text-white font-semibold hover:bg-wa-teal disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> Exportar {format.toUpperCase()} ({previewCount})
        </button>
      </div>
    </div>
  );
}
