import { DEFAULT_QUICK_REPLIES, mergeSettings } from './defaults';
import { getExtApi, hasExtStorage, type ExtStorageChange } from './extApi';
import type {
  ActivityLogEntry,
  ContactNote,
  ExtensionSettings,
  QuickReply,
  TaskItem,
  UpdateState
} from './types';

export const STORAGE_KEYS = {
  settings: 'wap_settings',
  quickReplies: 'wap_quick_replies',
  tasks: 'wap_tasks',
  contactNotes: 'wap_contact_notes',
  activityLog: 'wap_activity_log',
  updateState: 'wap_update_state',
  wallpaperDataUrl: 'wap_wallpaper_data_url',
  waTheme: 'wap_wa_theme',
  onboardingCompleted: 'wap_onboarding_completed'
} as const;

const MAX_ACTIVITY_LOG = 200;

export async function getSettings(): Promise<ExtensionSettings> {
  if (!hasExtStorage()) return mergeSettings();
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.settings);
  return mergeSettings(res[STORAGE_KEYS.settings]);
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.settings]: settings });
}

export async function patchSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = updater(current);
  await saveSettings(next);
  return next;
}

export function onSettingsChanged(cb: (settings: ExtensionSettings) => void): () => void {
  const storage = getExtApi()?.storage;
  if (!hasExtStorage() || !storage?.onChanged) return () => {};
  const listener = (changes: Record<string, ExtStorageChange>, area: string) => {
    if (area !== 'local' || !changes[STORAGE_KEYS.settings]) return;
    cb(mergeSettings(changes[STORAGE_KEYS.settings].newValue));
  };
  storage.onChanged.addListener(listener);
  return () => storage.onChanged.removeListener(listener);
}

export async function getQuickReplies(): Promise<QuickReply[]> {
  if (!hasExtStorage()) return [...DEFAULT_QUICK_REPLIES];
  const local = getExtApi()!.storage.local;
  const res = await local.get(STORAGE_KEYS.quickReplies);
  const list = res[STORAGE_KEYS.quickReplies];
  if (!Array.isArray(list)) {
    await local.set({ [STORAGE_KEYS.quickReplies]: DEFAULT_QUICK_REPLIES });
    return [...DEFAULT_QUICK_REPLIES];
  }
  return list as QuickReply[];
}

export async function saveQuickReplies(replies: QuickReply[]): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.quickReplies]: replies });
}

export async function getTasks(): Promise<TaskItem[]> {
  if (!hasExtStorage()) return [];
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.tasks);
  return Array.isArray(res[STORAGE_KEYS.tasks]) ? (res[STORAGE_KEYS.tasks] as TaskItem[]) : [];
}

export async function saveTasks(tasks: TaskItem[]): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.tasks]: tasks });
}

export async function getContactNotes(): Promise<Record<string, ContactNote>> {
  if (!hasExtStorage()) return {};
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.contactNotes);
  const map = res[STORAGE_KEYS.contactNotes];
  return map && typeof map === 'object' ? (map as Record<string, ContactNote>) : {};
}

export async function saveContactNote(note: ContactNote): Promise<void> {
  if (!hasExtStorage()) return;
  const all = await getContactNotes();
  all[note.chatId] = { ...note, updatedAt: Date.now() };
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.contactNotes]: all });
}

export async function getActivityLog(): Promise<ActivityLogEntry[]> {
  if (!hasExtStorage()) return [];
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.activityLog);
  return Array.isArray(res[STORAGE_KEYS.activityLog])
    ? (res[STORAGE_KEYS.activityLog] as ActivityLogEntry[])
    : [];
}

export async function appendActivityLog(entry: ActivityLogEntry): Promise<ActivityLogEntry[]> {
  const current = await getActivityLog();
  const next = [entry, ...current].slice(0, MAX_ACTIVITY_LOG);
  if (hasExtStorage()) {
    await getExtApi()!.storage.local.set({ [STORAGE_KEYS.activityLog]: next });
  }
  return next;
}

export async function clearActivityLog(): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.activityLog]: [] });
}

export async function getUpdateState(): Promise<UpdateState | null> {
  if (!hasExtStorage()) return null;
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.updateState);
  return (res[STORAGE_KEYS.updateState] as UpdateState | undefined) ?? null;
}

export async function saveUpdateState(state: UpdateState): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.updateState]: state });
}

export type WaTheme = 'dark' | 'light';

export async function getWaTheme(): Promise<WaTheme | null> {
  if (!hasExtStorage()) return null;
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.waTheme);
  const v = res[STORAGE_KEYS.waTheme];
  return v === 'dark' || v === 'light' ? v : null;
}

export async function saveWaTheme(theme: WaTheme): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.waTheme]: theme });
}

export function onWaThemeChanged(cb: (theme: WaTheme) => void): () => void {
  const storage = getExtApi()?.storage;
  if (!hasExtStorage() || !storage?.onChanged) return () => {};
  const listener = (changes: Record<string, ExtStorageChange>, area: string) => {
    if (area !== 'local' || !changes[STORAGE_KEYS.waTheme]) return;
    const v = changes[STORAGE_KEYS.waTheme].newValue;
    if (v === 'dark' || v === 'light') cb(v);
  };
  storage.onChanged.addListener(listener);
  return () => storage.onChanged.removeListener(listener);
}

export async function getOnboardingCompleted(): Promise<boolean> {
  if (!hasExtStorage()) return true;
  const res = await getExtApi()!.storage.local.get(STORAGE_KEYS.onboardingCompleted);
  return Boolean(res[STORAGE_KEYS.onboardingCompleted]);
}

export async function setOnboardingCompleted(done: boolean): Promise<void> {
  if (!hasExtStorage()) return;
  await getExtApi()!.storage.local.set({ [STORAGE_KEYS.onboardingCompleted]: done });
}
