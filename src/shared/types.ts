export interface PrivacySettings {
  recoverDeletedMessages: boolean;
  blurContactNames: boolean;
  blurContactPhotos: boolean;
  blurRecentMessages: boolean;
  blurConversationMessages: boolean;
  blurMessageComposer: boolean;
  hideTypingStatus: boolean;
  hideRecordingStatus: boolean;
  viewStatusSilently: boolean;
  playAudioPrivately: boolean;
  disableReadReceipts: boolean;
  hideOnlineStatus: boolean;
  disableCalls: boolean;
  hideTabUnreadCount: boolean;
}

export interface WallpaperConfig {
  enabled: boolean;
  sourceType: 'none' | 'upload' | 'url';
  url: string;
  opacity: number; // 0.1 .. 1
  blur: number; // 0 .. 20 (px)
  fit: 'cover' | 'contain';
}

export interface CustomizationSettings {
  notifyOnlineActivity: boolean;
  notifyTypingRecording: boolean;
  notificationSound: boolean;
  monitoredContactIds: string[]; // empty = monitor all
  preventChatListJump: boolean;
  keepSearchResultsOnReply: boolean;
  wallpaper: WallpaperConfig;
}

export interface ButtonsSettings {
  likeButton: boolean;
  aiAssistantButton: boolean;
  pinChatButton: boolean;
  newChatButton: boolean;
  markReadUnreadButton: boolean;
  transcribeAudioButton: boolean;
  translateMessageButton: boolean;
  downloadStatusButton: boolean;
  quickRepliesButton: boolean;
  addTaskButton: boolean;
  saveContactButton: boolean;
  chatInfoButton: boolean;
}

export type AiProvider = 'gemini' | 'openai';
export type TranslationEngine = 'google_free' | 'ai';

export interface AiConfig {
  provider: AiProvider;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  openaiWhisperModel: string;
  translationEngine: TranslationEngine;
  translationTargetLang: string;
  customSystemPrompt: string;
}

export type UpdateSourceType = 'github' | 'custom_json';

export interface UpdateConfig {
  enabled: boolean;
  sourceType: UpdateSourceType;
  githubRepo: string; // e.g. "owner/repo"
  customJsonUrl: string;
  checkIntervalHours: number;
}

export type CallVideoQuality = 'auto' | 'ultra_eco' | 'eco' | 'standard';

export interface CallRecordingSettings {
  enabled: boolean;
  autoRecord: boolean;
  recordVideo: boolean;
  autoDownloadOnEnd: boolean;
  videoQuality?: CallVideoQuality;
}

export interface CallRecordingRecord {
  id: string;
  contactName: string;
  kind: 'audio' | 'video';
  startedAt: number;
  durationMs: number;
  mimetype: string;
  filename: string;
  sizeBytes: number;
}

export interface CallStatePayload {
  active: boolean;
  recording: boolean;
  hasVideo: boolean;
  hasRemoteAudio?: boolean;
  startedAt?: number;
  recordingStartedAt?: number;
  recordedBytes?: number;
  contactName?: string;
}

export interface CallEncodingProgressPayload {
  active: boolean;
  stage: string;
  percent: number;
  detail?: string;
  kind?: 'audio' | 'video';
}

export interface ExtensionSettings {
  privacy: PrivacySettings;
  customization: CustomizationSettings;
  buttons: ButtonsSettings;
  ai: AiConfig;
  update: UpdateConfig;
  callRecording: CallRecordingSettings;
}

export interface QuickReply {
  id: string;
  title: string;
  shortcut: string; // e.g. "/oi"
  body: string;
  createdAt: number;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  chatId?: string;
  chatName?: string;
  dueAt?: number;
  done: boolean;
  createdAt: number;
}

export interface ContactNote {
  chatId: string;
  name?: string;
  phone?: string;
  company?: string;
  email?: string;
  notes: string;
  updatedAt: number;
}

export type DeletedMessageType = 'text' | 'audio' | 'ptt' | 'image' | 'video' | 'other';
export type DeletedMessageSourceKind = 'status' | 'group' | 'channel' | 'chat';

export interface DeletedMessageRecord {
  id: string;
  chatId: string;
  chatName: string;
  senderId: string;
  senderName: string;
  senderPhone?: string;
  sourceKind?: DeletedMessageSourceKind;
  type: DeletedMessageType;
  body: string;
  caption?: string;
  mimetype?: string;
  filename?: string;
  thumbnailDataUrl?: string;
  hasMediaBlob: boolean;
  originalTimestamp: number;
  deletedAt: number;
  viewedAt?: number;
}

export interface ActivityLogEntry {
  id: string;
  chatId: string;
  name: string;
  kind: 'online' | 'typing' | 'recording';
  timestamp: number;
}

export interface WaContactRecord {
  id: string;
  name: string;
  pushName: string;
  phone: string;
  isMyContact: boolean;
  isBusiness: boolean;
  hasChat: boolean;
  isGroup: boolean;
  labels: string[];
  lastMessageAt?: number;
  unreadCount?: number;
  isPinned?: boolean;
}

export interface WaGroupMember {
  id: string;
  phone: string;
  name: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

export interface WaGroupRecord {
  id: string;
  subject: string;
  description: string;
  ownerId: string;
  createdAt?: number;
  memberCount: number;
  isAnnounce?: boolean;
  isRestrict?: boolean;
  members: WaGroupMember[];
}

export interface WaLabelRecord {
  id: string;
  name: string;
  color: string;
  chatIds: string[];
}

export interface WaChatSummary {
  id: string;
  name: string;
  phone: string;
  isGroup: boolean;
  isMyContact: boolean;
  isPinned: boolean;
  unreadCount: number;
  labels: string[];
  lastMessageAt?: number;
}

export interface WaMessageRecord {
  id: string;
  chatId: string;
  chatName: string;
  senderId: string;
  senderName: string;
  fromMe: boolean;
  type: string;
  body: string;
  timestamp: number; // ms
}

export interface WaExportSnapshot {
  collectedAt: number;
  source: 'store' | 'indexeddb' | 'hybrid' | 'empty';
  contacts: WaContactRecord[];
  chats: WaChatSummary[];
  groups: WaGroupRecord[];
  labels: WaLabelRecord[];
  messages: WaMessageRecord[];
}

export type ExportCategory = 'contacts' | 'groups' | 'labels' | 'countries' | 'messages';

export type ExportMode =
  | 'contacts_all'
  | 'contacts_with_chat'
  | 'contacts_unsaved_with_chat'
  | 'groups_info'
  | 'groups_members'
  | 'labels_selected'
  | 'countries_all'
  | 'countries_selected'
  | 'messages_period';

export type ExportFormat = 'csv' | 'xlsx' | 'json';

export interface ExportRequest {
  mode: ExportMode;
  format: ExportFormat;
  selectedGroupIds?: string[];
  selectedLabelIds?: string[];
  selectedDdis?: string[];
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  chatId?: string; // empty = all chats
}

export interface ExportDataset {
  sheetName: string;
  filenameBase: string;
  headers: string[];
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
}

export interface UpdateCheckResult {
  checkedAt: number;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  downloadUrl?: string;
  releaseUrl?: string;
  changelog?: string;
  sha256?: string;
  error?: string;
}

export interface UpdateState extends UpdateCheckResult {
  lastNotifiedVersion?: string;
}

export type AiAssistAction =
  | 'reply'
  | 'improve'
  | 'formal'
  | 'casual'
  | 'shorten'
  | 'fix_grammar'
  | 'summarize'
  | 'custom';

export interface ActiveChatInfo {
  id: string;
  name: string;
  phone: string;
  isGroup: boolean;
  isMyContact: boolean;
  isPinned: boolean;
  unreadCount: number;
  labels: string[];
  participantCount?: number;
  description?: string;
  recentMessages: Array<{
    id: string;
    fromMe: boolean;
    senderName: string;
    body: string;
    timestamp: number;
  }>;
}
