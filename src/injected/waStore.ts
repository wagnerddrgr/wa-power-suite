import type {
  WaChatSummary,
  WaContactRecord,
  WaExportSnapshot,
  WaGroupMember,
  WaGroupRecord,
  WaLabelRecord,
  WaMessageRecord
} from '@shared/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface WaModules {
  ChatCollection?: any;
  ContactCollection?: any;
  MsgCollection?: any;
  GroupMetadataCollection?: any;
  LabelCollection?: any;
  PresenceCollection?: any;
  StatusV3Collection?: any;
  CallCollection?: any;
  SendMsg?: any;
  SendTextMsg?: any;
  ChatState?: any;
  SendSeen?: any;
  SendStatusSeen?: any;
  SendPlayed?: any;
  PresenceAction?: any;
  UpdateUnread?: any;
  PinChat?: any;
  DownloadManager?: any;
  DownloadMedia?: any;
  Cmd?: any;
  WidFactory?: any;
}

const cachedModules: WaModules = {};
let webpackScanned = false;

function tryRequire(name: string): any {
  const req = (window as any).require;
  if (typeof req !== 'function') return undefined;
  try {
    return req(name);
  } catch {
    return undefined;
  }
}

function getCollection(mod: any, propNames: string[]): any {
  if (!mod) return undefined;
  if (typeof mod.getModelsArray === 'function') return mod;
  for (const name of propNames) {
    const candidate = mod[name];
    if (candidate) return candidate;
  }
  return mod.default ?? mod;
}

export function discoverModules(): WaModules {
  // Strategy 1: Comet / Meta window.require
  if (!cachedModules.ChatCollection) {
    cachedModules.ChatCollection = getCollection(tryRequire('WAWebChatCollection'), [
      'ChatCollection',
      'Chat'
    ]);
  }
  if (!cachedModules.ContactCollection) {
    cachedModules.ContactCollection = getCollection(tryRequire('WAWebContactCollection'), [
      'ContactCollection',
      'Contact'
    ]);
  }
  if (!cachedModules.MsgCollection) {
    cachedModules.MsgCollection = getCollection(tryRequire('WAWebMsgCollection'), [
      'MsgCollection',
      'Msg'
    ]);
  }
  if (!cachedModules.GroupMetadataCollection) {
    cachedModules.GroupMetadataCollection = getCollection(
      tryRequire('WAWebGroupMetadataCollection'),
      ['GroupMetadataCollection', 'GroupMetadata']
    );
  }
  if (!cachedModules.LabelCollection) {
    cachedModules.LabelCollection = getCollection(tryRequire('WAWebLabelCollection'), [
      'LabelCollection',
      'Label'
    ]);
  }
  if (!cachedModules.PresenceCollection) {
    cachedModules.PresenceCollection = getCollection(tryRequire('WAWebPresenceCollection'), [
      'PresenceCollection',
      'Presence'
    ]);
  }
  if (!cachedModules.StatusV3Collection) {
    cachedModules.StatusV3Collection = getCollection(tryRequire('WAWebStatusV3Collection'), [
      'StatusV3Collection',
      'StatusV3'
    ]);
  }
  if (!cachedModules.CallCollection) {
    cachedModules.CallCollection = getCollection(tryRequire('WAWebCallCollection'), [
      'CallCollection',
      'Call'
    ]);
  }
  if (!cachedModules.SendMsg) {
    cachedModules.SendMsg = tryRequire('WAWebSendMsgChatAction');
  }
  if (!cachedModules.SendTextMsg) {
    cachedModules.SendTextMsg = tryRequire('WAWebSendTextMsgChatAction');
  }
  if (!cachedModules.ChatState) {
    cachedModules.ChatState =
      tryRequire('WAWebChatStateBridge') ?? tryRequire('WAWebSendChatState');
  }
  if (!cachedModules.SendSeen) {
    cachedModules.SendSeen =
      tryRequire('WAWebUpdateUnreadChatAction') ?? tryRequire('WAWebSendSeen');
  }
  if (!cachedModules.SendStatusSeen) {
    cachedModules.SendStatusSeen =
      tryRequire('WAWebSendStatusSeenAction') ?? tryRequire('WAWebStatusReadAction');
  }
  if (!cachedModules.SendPlayed) {
    cachedModules.SendPlayed =
      tryRequire('WAWebSendPlayedAction') ?? tryRequire('WAWebMsgReceiptAction');
  }
  if (!cachedModules.PresenceAction) {
    cachedModules.PresenceAction =
      tryRequire('WAWebPresenceChatAction') ?? tryRequire('WAWebSetPresenceAction');
  }
  if (!cachedModules.UpdateUnread) {
    cachedModules.UpdateUnread = tryRequire('WAWebUpdateUnreadChatAction');
  }
  if (!cachedModules.PinChat) {
    cachedModules.PinChat = tryRequire('WAWebSetPinChatAction') ?? tryRequire('WAWebPinChatAction');
  }
  if (!cachedModules.DownloadManager) {
    cachedModules.DownloadManager =
      tryRequire('WAWebDownloadManager')?.downloadManager ??
      tryRequire('WAWebDownloadManager');
  }
  if (!cachedModules.DownloadMedia) {
    cachedModules.DownloadMedia =
      tryRequire('WAWebDownloadMedia') ?? tryRequire('WAWebDownloadMediaAction');
  }
  if (!cachedModules.Cmd) {
    cachedModules.Cmd = tryRequire('WAWebCmd')?.Cmd ?? tryRequire('WAWebCmd');
  }
  if (!cachedModules.WidFactory) {
    cachedModules.WidFactory = tryRequire('WAWebWidFactory');
  }

  // Strategy 2: Webpack chunk scan fallback
  const chunk = (window as any).webpackChunkwhatsapp_web_client;
  if (!webpackScanned && Array.isArray(chunk) && !cachedModules.ChatCollection) {
    webpackScanned = true;
    try {
      const id = `wap-probe-${Date.now()}`;
      chunk.push([
        [id],
        {},
        (wpReq: any) => {
          const mods = wpReq?.c || {};
          for (const key of Object.keys(mods)) {
            const exp = mods[key]?.exports;
            if (!exp || typeof exp !== 'object') continue;
            if (!cachedModules.ChatCollection && exp.ChatCollection?.getModelsArray) {
              cachedModules.ChatCollection = exp.ChatCollection;
            }
            if (!cachedModules.ContactCollection && exp.ContactCollection?.getModelsArray) {
              cachedModules.ContactCollection = exp.ContactCollection;
            }
            if (!cachedModules.MsgCollection && exp.MsgCollection?.getModelsArray) {
              cachedModules.MsgCollection = exp.MsgCollection;
            }
            if (!cachedModules.PresenceCollection && exp.PresenceCollection?.getModelsArray) {
              cachedModules.PresenceCollection = exp.PresenceCollection;
            }
            if (!cachedModules.SendSeen && typeof exp.sendSeen === 'function') {
              cachedModules.SendSeen = exp;
            }
            if (!cachedModules.SendTextMsg && typeof exp.sendTextMsgToChat === 'function') {
              cachedModules.SendTextMsg = exp;
            }
            if (!cachedModules.ChatState && typeof exp.sendChatstateComposing === 'function') {
              cachedModules.ChatState = exp;
            }
            if (!cachedModules.Cmd && exp.Cmd?.openChatBottom) {
              cachedModules.Cmd = exp.Cmd;
            }
          }
        }
      ]);
    } catch {
      // Ignore webpack probing errors
    }
  }

  return cachedModules;
}

export function jidToString(wid: any): string {
  if (!wid) return '';
  if (typeof wid === 'string') return wid;
  if (typeof wid._serialized === 'string') return wid._serialized;
  if (typeof wid.toString === 'function') {
    const s = wid.toString();
    if (s && s !== '[object Object]') return s;
  }
  if (wid.user && wid.server) return `${wid.user}@${wid.server}`;
  return '';
}

export function jidToPhone(jid: string): string {
  if (!jid || jid.endsWith('@g.us') || jid.includes('broadcast') || jid.endsWith('@newsletter')) {
    return '';
  }
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function safeModelsArray(col: any): any[] {
  if (!col) return [];
  try {
    if (typeof col.getModelsArray === 'function') return col.getModelsArray();
    if (Array.isArray(col.models)) return col.models;
    if (Array.isArray(col._models)) return col._models;
  } catch {
    return [];
  }
  return [];
}

function toMs(ts: any): number {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? n * 1000 : n;
}

function readIdbStore(db: IDBDatabase, storeName: string, limit = 5000): Promise<any[]> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll(undefined, limit);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function readModelStorageSnapshot(): Promise<{
  contacts: any[];
  chats: any[];
  groups: any[];
  labels: any[];
  labelAssociations: any[];
  messages: any[];
}> {
  return new Promise((resolve) => {
    const empty = {
      contacts: [],
      chats: [],
      groups: [],
      labels: [],
      labelAssociations: [],
      messages: []
    };
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open('model-storage');
    } catch {
      resolve(empty);
      return;
    }
    req.onerror = () => resolve(empty);
    req.onblocked = () => resolve(empty);
    req.onsuccess = async () => {
      const db = req.result;
      try {
        const [contacts, chats, groups, labels, labelAssociations, messages] = await Promise.all([
          readIdbStore(db, 'contact', 10000),
          readIdbStore(db, 'chat', 5000),
          readIdbStore(db, 'group-metadata', 2000),
          readIdbStore(db, 'label', 500),
          readIdbStore(db, 'label-association', 10000),
          readIdbStore(db, 'message', 10000)
        ]);
        db.close();
        resolve({ contacts, chats, groups, labels, labelAssociations, messages });
      } catch {
        db.close();
        resolve(empty);
      }
    };
  });
}

export async function getExportSnapshot(): Promise<WaExportSnapshot> {
  const mods = discoverModules();
  const idb = await readModelStorageSnapshot();

  const storeContacts = safeModelsArray(mods.ContactCollection);
  const storeChats = safeModelsArray(mods.ChatCollection);
  const storeGroups = safeModelsArray(mods.GroupMetadataCollection);
  const storeLabels = safeModelsArray(mods.LabelCollection);
  const storeMsgs = safeModelsArray(mods.MsgCollection);

  const hasStore = storeContacts.length > 0 || storeChats.length > 0;
  const hasIdb = idb.contacts.length > 0 || idb.chats.length > 0 || idb.messages.length > 0;
  const source: WaExportSnapshot['source'] =
    hasStore && hasIdb ? 'hybrid' : hasStore ? 'store' : hasIdb ? 'indexeddb' : 'empty';

  // Labels & associations
  const labelMap = new Map<string, WaLabelRecord>();
  const chatLabelsMap = new Map<string, Set<string>>();

  const addChatLabel = (chatId: string, labelId: string) => {
    if (!chatId || !labelId) return;
    if (!chatLabelsMap.has(chatId)) chatLabelsMap.set(chatId, new Set());
    chatLabelsMap.get(chatId)!.add(labelId);
    const lbl = labelMap.get(labelId);
    if (lbl && !lbl.chatIds.includes(chatId)) {
      lbl.chatIds.push(chatId);
    }
  };

  for (const l of [...storeLabels, ...idb.labels]) {
    const id = String(l.id ?? '');
    if (!id) continue;
    if (!labelMap.has(id)) {
      labelMap.set(id, {
        id,
        name: String(l.name || `Etiqueta ${id}`),
        color: String(l.hexColor || l.color || '#00a884'),
        chatIds: []
      });
    }
    const items = l.labelItemCollection?.getModelsArray?.() ?? l.chatIds ?? [];
    for (const item of items) {
      const cid = typeof item === 'string' ? item : jidToString(item.parentId ?? item.id);
      if (cid) addChatLabel(cid, id);
    }
  }

  for (const assoc of idb.labelAssociations) {
    const lid = String(assoc.labelId ?? '');
    const aid = String(assoc.associationId ?? assoc.parentId ?? '');
    if (lid && aid) addChatLabel(aid, lid);
  }

  // Chats
  const chatMap = new Map<string, WaChatSummary>();
  const ingestChat = (c: any) => {
    const id = jidToString(c.id);
    if (!id || id === 'status@broadcast' || id.endsWith('@newsletter')) return;
    const isGroup = Boolean(c.isGroup ?? id.endsWith('@g.us'));
    const existing = chatMap.get(id);
    const name = String(c.formattedTitle || c.name || c.contact?.name || c.contact?.pushname || existing?.name || id);
    const labels = Array.from(
      new Set([
        ...(existing?.labels || []),
        ...(Array.isArray(c.labels) ? c.labels.map(String) : []),
        ...Array.from(chatLabelsMap.get(id) || [])
      ])
    );
    for (const lid of labels) addChatLabel(id, lid);

    chatMap.set(id, {
      id,
      name,
      phone: isGroup ? '' : jidToPhone(c.contact?.phoneNumber ? jidToString(c.contact.phoneNumber) : id),
      isGroup,
      isMyContact: Boolean(c.contact?.isMyContact ?? existing?.isMyContact ?? false),
      isPinned: Boolean((c.pin ?? 0) > 0 || existing?.isPinned),
      unreadCount: Number(c.unreadCount ?? existing?.unreadCount ?? 0),
      labels,
      lastMessageAt: Math.max(toMs(c.t), existing?.lastMessageAt ?? 0) || undefined
    });
  };

  for (const c of idb.chats) ingestChat(c);
  for (const c of storeChats) ingestChat(c);

  // Contacts
  const contactMap = new Map<string, WaContactRecord>();
  const ingestContact = (c: any) => {
    const id = jidToString(c.id);
    if (!id || id.includes('broadcast') || id.endsWith('@newsletter')) return;
    const isGroup = Boolean(c.isGroup ?? id.endsWith('@g.us'));
    const existing = contactMap.get(id);
    const phoneRaw = c.phoneNumber ? jidToString(c.phoneNumber) : id;
    const phone = isGroup ? '' : jidToPhone(phoneRaw);
    const chat = chatMap.get(id);
    const isMyContact = Boolean(
      c.isMyContact ?? c.isAddressBookContact ?? existing?.isMyContact ?? false
    );
    if (chat && isMyContact) chat.isMyContact = true;

    const labels = Array.from(
      new Set([
        ...(existing?.labels || []),
        ...(Array.isArray(c.labels) ? c.labels.map(String) : []),
        ...Array.from(chatLabelsMap.get(id) || []),
        ...(chat?.labels || [])
      ])
    );

    contactMap.set(id, {
      id,
      name: String(c.name || c.formattedName || existing?.name || c.pushname || ''),
      pushName: String(c.pushname || c.notifyName || existing?.pushName || ''),
      phone: phone || existing?.phone || '',
      isMyContact,
      isBusiness: Boolean(c.isBusiness ?? existing?.isBusiness ?? false),
      hasChat: Boolean(chat || existing?.hasChat),
      isGroup,
      labels,
      lastMessageAt: chat?.lastMessageAt ?? existing?.lastMessageAt,
      unreadCount: chat?.unreadCount ?? existing?.unreadCount,
      isPinned: chat?.isPinned ?? existing?.isPinned
    });
  };

  for (const c of idb.contacts) ingestContact(c);
  for (const c of storeContacts) ingestContact(c);

  // Groups
  const groupMap = new Map<string, WaGroupRecord>();
  const ingestGroup = (g: any) => {
    const id = jidToString(g.id);
    if (!id || !id.endsWith('@g.us')) return;
    const rawParticipants =
      g.participants?.getModelsArray?.() ??
      (Array.isArray(g.participants) ? g.participants : []);
    const chat = chatMap.get(id);

    const members: WaGroupMember[] = rawParticipants.map((p: any) => {
      const pid = jidToString(p.id ?? p);
      const contact = contactMap.get(pid);
      const phone = p.phoneNumber ? jidToPhone(jidToString(p.phoneNumber)) : jidToPhone(pid);
      return {
        id: pid,
        phone: phone || contact?.phone || '',
        name: contact?.name || contact?.pushName || p.contact?.name || p.contact?.pushname || '',
        isAdmin: Boolean(p.isAdmin || p.isSuperAdmin),
        isSuperAdmin: Boolean(p.isSuperAdmin)
      };
    });

    const existing = groupMap.get(id);
    if (existing && members.length < existing.members.length) {
      // Keep richer participant list
      return;
    }

    groupMap.set(id, {
      id,
      subject: String(g.subject || chat?.name || existing?.subject || id),
      description: String(g.desc || g.description || existing?.description || ''),
      ownerId: jidToString(g.owner) || existing?.ownerId || '',
      createdAt: toMs(g.creation) || existing?.createdAt,
      memberCount: Math.max(members.length, Number(g.size ?? 0), existing?.memberCount ?? 0),
      isAnnounce: Boolean(g.announce ?? existing?.isAnnounce),
      isRestrict: Boolean(g.restrict ?? existing?.isRestrict),
      members
    });
  };

  for (const g of idb.groups) ingestGroup(g);
  for (const g of storeGroups) ingestGroup(g);

  // Ensure groups present only as chats still appear in groups list
  for (const ch of chatMap.values()) {
    if (ch.isGroup && !groupMap.has(ch.id)) {
      groupMap.set(ch.id, {
        id: ch.id,
        subject: ch.name,
        description: '',
        ownerId: '',
        memberCount: 0,
        members: []
      });
    }
  }

  // Messages
  const msgMap = new Map<string, WaMessageRecord>();
  const ingestMsg = (m: any) => {
    const id = jidToString(m.id);
    if (!id) return;
    const chatId =
      jidToString(m.id?.remote) ||
      jidToString(m.fromMe ? m.to : m.from) ||
      jidToString(m.chatId);
    if (!chatId || chatId === 'status@broadcast') return;
    const type = String(m.type || 'chat');
    if (type === 'protocol' || type === 'gp2' || type === 'e2e_notification') return;

    const fromMe = Boolean(m.fromMe ?? m.id?.fromMe);
    const senderId = fromMe
      ? 'me'
      : jidToString(m.author ?? m.from ?? chatId);
    const chat = chatMap.get(chatId);
    const senderContact = senderId !== 'me' ? contactMap.get(senderId) : undefined;
    const body = String(m.body ?? m.caption ?? m.text ?? (type !== 'chat' ? `[${type}]` : ''));

    msgMap.set(id, {
      id,
      chatId,
      chatName: chat?.name || chatId,
      senderId,
      senderName: senderContact?.name || senderContact?.pushName || m.notifyName || senderId,
      fromMe,
      type,
      body,
      timestamp: toMs(m.t)
    });
  };

  for (const m of idb.messages) ingestMsg(m);
  for (const m of storeMsgs) ingestMsg(m);

  return {
    collectedAt: Date.now(),
    source,
    contacts: Array.from(contactMap.values()),
    chats: Array.from(chatMap.values()),
    groups: Array.from(groupMap.values()),
    labels: Array.from(labelMap.values()),
    messages: Array.from(msgMap.values())
  };
}
