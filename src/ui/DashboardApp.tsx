import { useEffect, useState } from 'react';
import {
  CheckSquare,
  Download,
  Palette,
  PanelRightOpen,
  RefreshCw,
  Shield,
  Sparkles,
  X
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '@shared/defaults';
import {
  getManifestVersion,
  hasWhatsAppHostPermission,
  isFirefoxBrowser,
  openSidebarFromUi,
  requestWhatsAppHostPermission
} from '@shared/extApi';
import {
  getSettings,
  getWaTheme,
  onSettingsChanged,
  onWaThemeChanged,
  saveSettings,
  type WaTheme
} from '@shared/storage';
import type { ExtensionSettings } from '@shared/types';
import { ButtonsAiTab } from './tabs/ButtonsAiTab';
import { CustomizationTab } from './tabs/CustomizationTab';
import { ExportTab } from './tabs/ExportTab';
import { PrivacyTab } from './tabs/PrivacyTab';
import { UpdateTab } from './tabs/UpdateTab';
import { WorkspaceTab } from './tabs/WorkspaceTab';

type TabId = 'privacy' | 'custom' | 'buttons' | 'export' | 'workspace' | 'update';

const TABS: Array<{ id: TabId; label: string; Icon: typeof Shield }> = [
  { id: 'privacy', label: 'Privacidade', Icon: Shield },
  { id: 'custom', label: 'Visual', Icon: Palette },
  { id: 'buttons', label: 'Botões & IA', Icon: Sparkles },
  { id: 'export', label: 'Exportar', Icon: Download },
  { id: 'workspace', label: 'Tarefas', Icon: CheckSquare },
  { id: 'update', label: 'Update', Icon: RefreshCw }
];

export interface DashboardAppProps {
  mode: 'popup' | 'sidepanel' | 'drawer';
  onClose?: () => void;
  onOpenVault?: () => void;
  onOpenCallRecordings?: () => void;
}

function getInitialTheme(mode: DashboardAppProps['mode']): WaTheme {
  if (mode === 'drawer' && typeof document !== 'undefined') {
    const dt = document.documentElement.dataset.wapTheme;
    if (dt === 'dark' || dt === 'light') return dt;
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function DashboardApp({
  mode,
  onClose,
  onOpenVault,
  onOpenCallRecordings
}: DashboardAppProps) {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<TabId>('privacy');
  const [loaded, setLoaded] = useState(false);
  const [hasHostPerm, setHasHostPerm] = useState(true);
  const [theme, setTheme] = useState<WaTheme>(() => getInitialTheme(mode));

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      setLoaded(true);
    });
    if (mode !== 'drawer') {
      hasWhatsAppHostPermission().then(setHasHostPerm).catch(() => {});
    }
    return onSettingsChanged(setSettings);
  }, [mode]);

  useEffect(() => {
    const apply = (nextTheme: WaTheme) => {
      setTheme(nextTheme);
      // Never mutate classes on WhatsApp Web's own <html> when running inside the Shadow DOM drawer.
      if (mode !== 'drawer') {
        document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      }
    };

    if (mode === 'drawer') {
      const current = document.documentElement.dataset.wapTheme;
      if (current === 'dark' || current === 'light') {
        apply(current);
      }
    }

    getWaTheme().then((stored) => {
      if (stored) {
        apply(stored);
      } else {
        apply(getInitialTheme(mode));
      }
    });
    return onWaThemeChanged(apply);
  }, [mode]);

  const handleUpdate = (updater: (s: ExtensionSettings) => ExtensionSettings) => {
    setSettings((prev) => {
      const next = updater(prev);
      saveSettings(next).catch(() => {});
      return next;
    });
  };

  const openSidePanel = () => {
    const firefoxPopup = mode === 'popup' && isFirefoxBrowser();
    openSidebarFromUi()
      .then(() => {
        if (firefoxPopup) window.close();
      })
      .catch(() => {});
  };

  const handleGrantHostPermission = async () => {
    const granted = await requestWhatsAppHostPermission();
    setHasHostPerm(granted);
  };

  const version = getManifestVersion();

  const shellClass =
    mode === 'popup' ? 'popup-shell' : mode === 'drawer' ? 'drawer-shell' : 'sidepanel-shell';

  const content = (
    <div
      className={`flex flex-col bg-slate-50 dark:bg-[#111b21] text-slate-900 dark:text-[#e9edef] ${shellClass}`}
    >
      <header className="bg-wa-green-dark dark:bg-[#202c33] text-white dark:text-[#e9edef] px-3.5 py-2.5 flex items-center justify-between shadow-sm border-b border-transparent dark:border-[#2a3942]">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-white/15 dark:bg-[#00a884]/20 flex items-center justify-center font-bold text-sm">
            ⚡
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight">WA Power Suite</h1>
            <div className="text-[10px] text-emerald-100 dark:text-[#8696a0] leading-tight">
              v{version} • WhatsApp Web
            </div>
          </div>
        </div>
        {mode === 'popup' && (
          <button
            type="button"
            onClick={openSidePanel}
            title="Abrir como Painel Lateral"
            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 dark:bg-[#2a3942] dark:hover:bg-[#374248] transition"
          >
            <PanelRightOpen className="w-3.5 h-3.5" /> Fixar
          </button>
        )}
        {mode === 'drawer' && onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Fechar configurações"
            aria-label="Fechar configurações"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md bg-white/15 hover:bg-white/25 dark:bg-[#2a3942] dark:hover:bg-[#374248] transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </header>

      <nav className="grid grid-cols-6 bg-white dark:bg-[#202c33] border-b border-slate-200 dark:border-[#2a3942]">
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center py-2 px-1 gap-0.5 text-[10px] font-semibold border-b-2 transition ${
                active
                  ? 'border-wa-green text-wa-green-dark dark:text-[#00a884] bg-emerald-50/50 dark:bg-[#00a884]/10'
                  : 'border-transparent text-slate-500 dark:text-[#8696a0] hover:text-slate-800 dark:hover:text-[#e9edef] hover:bg-slate-50 dark:hover:bg-[#2a3942]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate max-w-full">{label}</span>
            </button>
          );
        })}
      </nav>

      <main className="flex-1 overflow-y-auto p-3">
        {mode !== 'drawer' && !hasHostPerm && (
          <div className="mb-3 p-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs flex items-center justify-between gap-2">
            <span>Permita o acesso ao WhatsApp Web para ativar todos os recursos.</span>
            <button
              type="button"
              onClick={handleGrantHostPermission}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 transition"
            >
              Permitir no WhatsApp Web
            </button>
          </div>
        )}
        {!loaded ? (
          <div className="text-xs text-slate-400 text-center py-10">Carregando...</div>
        ) : tab === 'privacy' ? (
          <PrivacyTab settings={settings} onUpdate={handleUpdate} onOpenVault={onOpenVault} />
        ) : tab === 'custom' ? (
          <CustomizationTab
            settings={settings}
            onUpdate={handleUpdate}
            onOpenCallRecordings={onOpenCallRecordings}
          />
        ) : tab === 'buttons' ? (
          <ButtonsAiTab settings={settings} onUpdate={handleUpdate} />
        ) : tab === 'export' ? (
          <ExportTab />
        ) : tab === 'workspace' ? (
          <WorkspaceTab onOpenVault={onOpenVault} onOpenCallRecordings={onOpenCallRecordings} />
        ) : (
          <UpdateTab settings={settings} onUpdate={handleUpdate} />
        )}
      </main>
    </div>
  );

  if (mode === 'drawer') {
    return <div className={theme === 'dark' ? 'dark h-full w-full' : 'h-full w-full'}>{content}</div>;
  }

  return content;
}
