import { extractMsgShortId } from './mediaUtils';
import type { CallRecordingRecord, DeletedMessageRecord } from './types';
import { countUnreadRecords, isDeletedRecordUnread } from './vaultUtils';

const DB_NAME = 'wap-vault-db';
const DB_VERSION = 2;

const STORE_DELETED = 'deletedMessages';
const STORE_MEDIA = 'deletedMediaBlobs';
const STORE_TRANSCRIPTS = 'transcripts';
const STORE_ASSETS = 'assets';
const STORE_CALL_RECS = 'callRecordings';
const STORE_CALL_BLOBS = 'callRecordingBlobs';

export interface MediaBlobRecord {
  id: string;
  blob: Blob;
  mimetype: string;
  filename: string;
  createdAt: number;
}

export interface TranscriptRecord {
  msgId: string;
  text: string;
  provider: string;
  createdAt: number;
}

export interface AssetRecord {
  key: string;
  data: Blob | string;
  mimetype?: string;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DELETED)) {
        const s = db.createObjectStore(STORE_DELETED, { keyPath: 'id' });
        s.createIndex('chatId', 'chatId', { unique: false });
        s.createIndex('deletedAt', 'deletedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TRANSCRIPTS)) {
        db.createObjectStore(STORE_TRANSCRIPTS, { keyPath: 'msgId' });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_CALL_RECS)) {
        const s = db.createObjectStore(STORE_CALL_RECS, { keyPath: 'id' });
        s.createIndex('startedAt', 'startedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CALL_BLOBS)) {
        db.createObjectStore(STORE_CALL_BLOBS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDeletedMessage(
  record: DeletedMessageRecord,
  media?: { blob: Blob; mimetype: string; filename: string }
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_DELETED, STORE_MEDIA], 'readwrite');
  const deletedStore = tx.objectStore(STORE_DELETED);
  if (record.viewedAt === undefined) {
    const getReq = deletedStore.get(record.id);
    getReq.onsuccess = () => {
      const existing = getReq.result as DeletedMessageRecord | undefined;
      const merged: DeletedMessageRecord =
        existing && typeof existing.viewedAt === 'number' && existing.viewedAt > 0
          ? { ...record, viewedAt: existing.viewedAt }
          : record;
      deletedStore.put(merged);
    };
  } else {
    deletedStore.put(record);
  }
  if (media) {
    tx.objectStore(STORE_MEDIA).put({
      id: record.id,
      blob: media.blob,
      mimetype: media.mimetype,
      filename: media.filename,
      createdAt: Date.now()
    } satisfies MediaBlobRecord);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getDeletedMessage(id: string): Promise<DeletedMessageRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readonly');
  return reqToPromise(tx.objectStore(STORE_DELETED).get(id));
}

export async function findDeletedMessageByAnyId(
  rawId: string
): Promise<DeletedMessageRecord | undefined> {
  if (!rawId) return undefined;
  const direct = await getDeletedMessage(rawId);
  if (direct) return direct;

  const shortTarget = extractMsgShortId(rawId);
  if (!shortTarget) return undefined;
  const all = await listDeletedMessages();
  return all.find(
    (item) => item.id === rawId || extractMsgShortId(item.id) === shortTarget
  );
}

export async function listDeletedMessages(chatId?: string): Promise<DeletedMessageRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readonly');
  const store = tx.objectStore(STORE_DELETED);
  const items: DeletedMessageRecord[] = chatId
    ? await reqToPromise(store.index('chatId').getAll(chatId))
    : await reqToPromise(store.getAll());
  return items.sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function deleteDeletedMessage(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_DELETED, STORE_MEDIA], 'readwrite');
  tx.objectStore(STORE_DELETED).delete(id);
  tx.objectStore(STORE_MEDIA).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearDeletedMessages(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_DELETED, STORE_MEDIA], 'readwrite');
  tx.objectStore(STORE_DELETED).clear();
  tx.objectStore(STORE_MEDIA).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDeletedMediaBlob(id: string): Promise<MediaBlobRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_MEDIA, 'readonly');
  return reqToPromise(tx.objectStore(STORE_MEDIA).get(id));
}

export async function saveTranscript(record: TranscriptRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_TRANSCRIPTS, 'readwrite');
  tx.objectStore(STORE_TRANSCRIPTS).put(record);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getTranscript(msgId: string): Promise<TranscriptRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_TRANSCRIPTS, 'readonly');
  return reqToPromise(tx.objectStore(STORE_TRANSCRIPTS).get(msgId));
}

export async function saveAsset(key: string, data: Blob | string, mimetype?: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  tx.objectStore(STORE_ASSETS).put({
    key,
    data,
    mimetype,
    updatedAt: Date.now()
  } satisfies AssetRecord);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAsset(key: string): Promise<AssetRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readonly');
  return reqToPromise(tx.objectStore(STORE_ASSETS).get(key));
}

export async function deleteAsset(key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  tx.objectStore(STORE_ASSETS).delete(key);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function countDeletedMessages(): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readonly');
  return reqToPromise(tx.objectStore(STORE_DELETED).count());
}

export async function countUnreadDeletedMessages(): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readonly');
  const items: DeletedMessageRecord[] = await reqToPromise(tx.objectStore(STORE_DELETED).getAll());
  return countUnreadRecords(items);
}

export async function markDeletedMessagesViewed(
  ids: string[],
  viewedAt = Date.now()
): Promise<number> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => Boolean(id))));
  if (uniqueIds.length === 0) return 0;

  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readwrite');
  const store = tx.objectStore(STORE_DELETED);
  let marked = 0;

  for (const id of uniqueIds) {
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as DeletedMessageRecord | undefined;
      if (existing && isDeletedRecordUnread(existing)) {
        store.put({ ...existing, viewedAt });
        marked += 1;
      }
    };
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return marked;
}

export async function markAllDeletedMessagesViewed(viewedAt = Date.now()): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(STORE_DELETED, 'readwrite');
  const store = tx.objectStore(STORE_DELETED);
  let marked = 0;

  const getAllReq = store.getAll();
  getAllReq.onsuccess = () => {
    const items = (getAllReq.result as DeletedMessageRecord[]) || [];
    for (const item of items) {
      if (isDeletedRecordUnread(item)) {
        store.put({ ...item, viewedAt });
        marked += 1;
      }
    }
  };

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return marked;
}

export async function saveCallRecording(record: CallRecordingRecord, blob: Blob): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CALL_RECS, STORE_CALL_BLOBS], 'readwrite');
  tx.objectStore(STORE_CALL_RECS).put(record);
  tx.objectStore(STORE_CALL_BLOBS).put({
    id: record.id,
    blob,
    mimetype: record.mimetype,
    filename: record.filename,
    createdAt: Date.now()
  } satisfies MediaBlobRecord);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listCallRecordings(): Promise<CallRecordingRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_CALL_RECS, 'readonly');
  const items: CallRecordingRecord[] = await reqToPromise(tx.objectStore(STORE_CALL_RECS).getAll());
  return items.sort((a, b) => b.startedAt - a.startedAt);
}

export async function getCallRecordingBlob(id: string): Promise<MediaBlobRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORE_CALL_BLOBS, 'readonly');
  return reqToPromise(tx.objectStore(STORE_CALL_BLOBS).get(id));
}

export async function deleteCallRecording(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CALL_RECS, STORE_CALL_BLOBS], 'readwrite');
  tx.objectStore(STORE_CALL_RECS).delete(id);
  tx.objectStore(STORE_CALL_BLOBS).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearCallRecordings(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CALL_RECS, STORE_CALL_BLOBS], 'readwrite');
  tx.objectStore(STORE_CALL_RECS).clear();
  tx.objectStore(STORE_CALL_BLOBS).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
