import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { getManifestVersion, isFirefoxBrowser, sendRuntimeMessage } from '@shared/extApi';
import { getUpdateState } from '@shared/storage';
import type { ExtensionSettings, UpdateState } from '@shared/types';
import { ToggleRow } from '../components/ToggleRow';

interface Props {
  settings: ExtensionSettings;
  onUpdate: (updater: (s: ExtensionSettings) => ExtensionSettings) => void;
}

export function UpdateTab({ settings, onUpdate }: Props) {
  const u = settings.update;
  const currentVersion = getManifestVersion();
  const isFirefox = isFirefoxBrowser();

  const [state, setState] = useState<UpdateState | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    getUpdateState().then(setState).catch(() => {});
  }, []);

  const setUpd = (patch: Partial<ExtensionSettings['update']>) => {
    onUpdate((s) => ({ ...s, update: { ...s.update, ...patch } }));
  };

  const handleCheck = async () => {
    setChecking(true);
    try {
      const res = await sendRuntimeMessage<{ ok: boolean; state?: UpdateState }>({
        type: 'CHECK_UPDATES',
        manual: true
      });
      if (res?.state) setState(res.state);
    } finally {
      setChecking(false);
    }
  };

  const handleDownload = async () => {
    if (!state?.downloadUrl) return;
    await sendRuntimeMessage({
      type: 'DOWNLOAD_UPDATE',
      url: state.downloadUrl
    });
  };

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase font-bold tracking-wider text-slate-500">
              Versão instalada
            </div>
            <div className="text-lg font-bold text-slate-800">v{currentVersion}</div>
          </div>
          <button
            type="button"
            disabled={checking}
            onClick={handleCheck}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-wa-green text-white text-xs font-semibold hover:bg-wa-green-dark disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Verificando...' : 'Verificar agora'}
          </button>
        </div>

        {state && (
          <div
            className={`p-2.5 rounded-lg text-xs ${
              state.error
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : state.updateAvailable
                  ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                  : 'bg-slate-50 text-slate-600 border border-slate-200'
            }`}
          >
            {state.error ? (
              <div>{state.error}</div>
            ) : state.updateAvailable ? (
              <div className="space-y-2">
                <div className="font-bold">Nova versão disponível: v{state.latestVersion}</div>
                {state.changelog && (
                  <pre className="whitespace-pre-wrap text-[11px] font-sans text-emerald-800 max-h-28 overflow-y-auto">
                    {state.changelog}
                  </pre>
                )}
                {state.downloadUrl && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-wa-green-dark text-white text-xs font-semibold hover:bg-wa-teal"
                  >
                    <Download className="w-3.5 h-3.5" /> Baixar atualização
                  </button>
                )}
              </div>
            ) : (
              <div>Você já está na versão mais recente (v{state.latestVersion}).</div>
            )}
            <div className="text-[10px] text-slate-400 mt-1">
              Última checagem: {new Date(state.checkedAt).toLocaleString('pt-BR')}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Configuração de Atualização Fora da Loja
        </h2>
        <ToggleRow
          label="Verificação automática de atualizações"
          checked={u.enabled}
          onChange={(v) => setUpd({ enabled: v })}
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fonte</label>
            <select
              value={u.sourceType}
              onChange={(e) =>
                setUpd({ sourceType: e.target.value === 'custom_json' ? 'custom_json' : 'github' })
              }
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="github">GitHub Releases</option>
              <option value="custom_json">URL update.json</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Intervalo (horas)</label>
            <input
              type="number"
              min={1}
              max={168}
              value={u.checkIntervalHours}
              onChange={(e) => setUpd({ checkIntervalHours: Math.max(1, Number(e.target.value) || 12) })}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        {u.sourceType === 'github' ? (
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Repositório GitHub (usuario/repositorio)
            </label>
            <input
              type="text"
              value={u.githubRepo}
              onChange={(e) => setUpd({ githubRepo: e.target.value })}
              placeholder="meu-usuario/whatsapp-web-extensao"
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              URL do update.json
            </label>
            <input
              type="url"
              value={u.customJsonUrl}
              onChange={(e) => setUpd({ customJsonUrl: e.target.value })}
              placeholder="https://meuservidor.com/wa-power-suite/update.json"
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm text-[11.5px] text-slate-600 space-y-1.5">
        {isFirefox ? (
          <>
            <div className="font-bold text-slate-800">Como atualizar no Firefox (sem loja):</div>
            <ol className="list-decimal list-inside space-y-1">
              <li>Baixe o novo pacote <code className="bg-slate-100 px-1 rounded">.xpi</code> acima.</li>
              <li>
                No <strong>Firefox Developer Edition / Nightly / ESR</strong> (ou pacote assinado), abra{' '}
                <code className="bg-slate-100 px-1 rounded">about:addons</code> → engrenagem →{' '}
                <strong>Instalar extensão de um arquivo...</strong> e selecione o <code className="bg-slate-100 px-1 rounded">.xpi</code>.
              </li>
              <li>
                No Firefox padrão (temporário), abra <code className="bg-slate-100 px-1 rounded">about:debugging</code> →{' '}
                <strong>Carregar extensão temporária...</strong> e selecione o novo <code className="bg-slate-100 px-1 rounded">.xpi</code>.
              </li>
            </ol>
            <div className="text-[11px] text-slate-500 pt-1">
              Para atualização automática própria no Firefox, publique o arquivo{' '}
              <code className="bg-slate-100 px-1 rounded">release/firefox-updates.json</code>.
            </div>
          </>
        ) : (
          <>
            <div className="font-bold text-slate-800">Como atualizar no Chrome (sem loja):</div>
            <ol className="list-decimal list-inside space-y-1">
              <li>Baixe o novo pacote <code className="bg-slate-100 px-1 rounded">.zip</code> acima.</li>
              <li>Extraia os arquivos substituindo o conteúdo da pasta da extensão.</li>
              <li>Abra <code className="bg-slate-100 px-1 rounded">chrome://extensions</code> e clique em <strong>Recarregar</strong>.</li>
            </ol>
            <div className="text-[11px] text-slate-500 pt-1">
              Para distribuição corporativa/CRX automática, publique o arquivo <code className="bg-slate-100 px-1 rounded">release/updates.xml</code> gerado por <code className="bg-slate-100 px-1 rounded">npm run package</code>.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
