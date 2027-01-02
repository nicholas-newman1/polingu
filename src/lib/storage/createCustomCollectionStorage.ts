import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import { userDb, type CustomCardCollection, type CustomCardRecord } from '../offlineDb/userDb';
import {
  markSyncedIfUnchanged,
  removeIfUnchanged,
  uploadPendingRows,
} from '../offlineDb/pendingWrites';
import { stripUndefined, undefinedToDeleteField } from './firestoreUtils';
import { onServerSnapshot } from './onServerSnapshot';
import type { CustomItemBase } from '../../types/customItems';
import { getCurrentUserId } from '../cachedAuth';
import { isOnline, sendOrLeaveQueued } from '../connection';

/**
 * Per-card subcollection storage.
 *
 * Data model:
 *   - Firestore:  users/{uid}/{collection}/{cardId}
 *   - IndexedDB:  customCards table, one row per card, keyed by `${collection}:${cardId}`
 *
 * API:
 *   - load():                 Fast cache read from IndexedDB.
 *   - subscribe(cb):          Listens to the server's list; updates IndexedDB and invokes cb on every change.
 *   - add/update/delete:      Single-card writes; optimistically update IndexedDB, then sync to Firestore.
 *   - uploadPending():        Uploads an item's waiting changes, before its server doc is changed by other means.
 *   - cacheServerChanges():   Records changes made to the server doc by other means in IndexedDB.
 *
 * Writes made without a connection stay flagged pendingSync=1 and are replayed by
 * syncPendingCustomCards, which runs with the other pending-data syncs, unless the item
 * is edited online first: they then go up with that edit. A write the server refuses is
 * undone on this device too, and the error is rethrown.
 */
export interface CollectionStorage<T extends CustomItemBase> {
  load(): Promise<T[]>;
  subscribe(onChange: (items: T[]) => void): Unsubscribe;
  add(item: T): Promise<void>;
  update(id: string, updates: Partial<T>): Promise<void>;
  delete(id: string): Promise<void>;
  uploadPending(id: string): Promise<void>;
  cacheServerChanges(id: string, changes: Partial<T>): Promise<void>;
}

function compoundKey(collectionName: CustomCardCollection, cardId: string): string {
  return `${collectionName}:${cardId}`;
}

async function readCachedItems<T>(collectionName: CustomCardCollection): Promise<T[]> {
  const rows = await userDb.customCards.where('collection').equals(collectionName).toArray();
  return rows.filter((r) => !r.pendingDelete).map((r) => r.data as T);
}

/** The learner to upload a change for straight away, or null for a guest or while offline. */
function onlineUserId(): string | null {
  return isOnline() ? getCurrentUserId() : null;
}

/** Caches an item edited on this device. `sent`: whether the edit is uploaded right after. */
async function cacheEditedItem<T extends CustomItemBase>(
  collectionName: CustomCardCollection,
  item: T,
  sent: boolean
): Promise<CustomCardRecord> {
  const record: CustomCardRecord = {
    compoundKey: compoundKey(collectionName, item.id),
    collection: collectionName,
    cardId: item.id,
    data: item,
    lastModified: Date.now(),
    pendingSync: 1,
    pendingDelete: 0,
    sent,
  };
  await userDb.customCards.put(record);
  return record;
}

/** The connection went before an edit cached as sent could be: the next one must send all of it. */
async function markUnsent(key: string): Promise<void> {
  await userDb.customCards.where('compoundKey').equals(key).modify({ sent: false });
}

async function markCachePendingDelete(
  collectionName: CustomCardCollection,
  cardId: string
): Promise<{ record?: CustomCardRecord; previous?: CustomCardRecord }> {
  const key = compoundKey(collectionName, cardId);
  return userDb.transaction('rw', userDb.customCards, async () => {
    const existing = await userDb.customCards.get(key);
    if (!existing) return {};
    const record = { ...existing, pendingDelete: 1, pendingSync: 1, lastModified: Date.now() };
    await userDb.customCards.put(record);
    return { record, previous: existing };
  });
}

/**
 * Puts a cached row back as it was before a write the server refused (`previous`
 * undefined: the row did not exist), unless it was saved again since. A refused
 * write would only fail again, so it is not left pending for the next sync.
 */
async function restoreIfUnchanged(
  written: CustomCardRecord,
  previous: CustomCardRecord | undefined
): Promise<void> {
  await userDb.transaction('rw', userDb.customCards, async () => {
    const row = await userDb.customCards.get(written.compoundKey);
    if (
      !row ||
      row.lastModified !== written.lastModified ||
      JSON.stringify(row.data) !== JSON.stringify(written.data)
    ) {
      return;
    }
    if (previous) await userDb.customCards.put(previous);
    else await userDb.customCards.delete(written.compoundKey);
  });
}

/** Uploads a pending row. It holds the whole item, so that is written in full. */
async function uploadRow(userId: string, row: CustomCardRecord): Promise<void> {
  const ref = doc(db, 'users', userId, row.collection, row.cardId);
  if (row.pendingDelete === 1) {
    await deleteDoc(ref);
    await removeIfUnchanged(userDb.customCards, row.compoundKey, row);
  } else {
    await setDoc(ref, row.data as object);
    await markSyncedIfUnchanged(userDb.customCards, row.compoundKey, row);
  }
}

/**
 * Push every custom-item change still waiting in IndexedDB (made offline) to
 * Firestore. Returns how many changes reached the server.
 */
export async function syncPendingCustomCards(): Promise<number> {
  const userId = onlineUserId();
  if (!userId) return 0;

  const pending = await userDb.customCards.where('pendingSync').equals(1).toArray();
  const keys = pending.map((r) => r.compoundKey);
  return uploadPendingRows(userDb.customCards, keys, (row) => uploadRow(userId, row));
}

async function removeCacheItem(
  collectionName: CustomCardCollection,
  cardId: string
): Promise<void> {
  await userDb.customCards.delete(compoundKey(collectionName, cardId));
}

/** `normalize` is applied to every item as it is written, here and on the server. */
export function createCustomCollectionStorage<T extends CustomItemBase>(
  collectionName: CustomCardCollection,
  normalize: (item: T) => T = (item) => item
): CollectionStorage<T> {
  async function load(): Promise<T[]> {
    return readCachedItems<T>(collectionName);
  }

  function subscribe(onChange: (items: T[]) => void): Unsubscribe {
    const userId = getCurrentUserId();
    if (!userId) {
      return () => {};
    }
    const colRef = collection(db, 'users', userId, collectionName);
    return onServerSnapshot(
      colRef,
      async (snapshot) => {
        const items = snapshot.docs.map((d) => d.data() as T);
        const snapshotIds = new Set(items.map((i) => i.id));

        // Rows with changes not yet on the server (made offline, or still
        // uploading) keep the local version until those changes sync.
        await userDb.transaction('rw', userDb.customCards, async () => {
          const existing = await userDb.customCards
            .where('collection')
            .equals(collectionName)
            .toArray();
          const pendingIds = new Set(existing.filter((r) => r.pendingSync).map((r) => r.cardId));

          const staleRows = existing.filter((r) => !snapshotIds.has(r.cardId) && !r.pendingSync);
          if (staleRows.length > 0) {
            await userDb.customCards.bulkDelete(staleRows.map((r) => r.compoundKey));
          }

          const now = Date.now();
          const records: CustomCardRecord[] = items
            .filter((item) => !pendingIds.has(item.id))
            .map((item) => ({
              compoundKey: compoundKey(collectionName, item.id),
              collection: collectionName,
              cardId: item.id,
              data: item,
              lastModified: now,
              pendingSync: 0,
              pendingDelete: 0,
            }));
          if (records.length > 0) {
            await userDb.customCards.bulkPut(records);
          }
        });

        const latest = await readCachedItems<T>(collectionName);
        onChange(latest);
      },
      (error) => {
        console.error(`Snapshot listener failed for ${collectionName}:`, error);
      }
    );
  }

  async function add(item: T): Promise<void> {
    const cleaned = stripUndefined(normalize(item));
    const previous = await userDb.customCards.get(compoundKey(collectionName, item.id));
    const userId = onlineUserId();
    const record = await cacheEditedItem(collectionName, cleaned, userId !== null);
    if (!userId) return;

    try {
      const ref = doc(db, 'users', userId, collectionName, item.id);
      const sent = await sendOrLeaveQueued(async () => {
        await setDoc(ref, cleaned as object);
        await markSyncedIfUnchanged(userDb.customCards, record.compoundKey, record);
      });
      if (!sent) await markUnsent(record.compoundKey);
    } catch (e) {
      console.error(`Failed to add ${collectionName}/${item.id}:`, e);
      await restoreIfUnchanged(record, previous);
      throw e;
    }
  }

  /** Fields set to `undefined` in `updates` are removed, here and on the server. */
  async function update(id: string, updates: Partial<T>): Promise<void> {
    const userId = onlineUserId();
    const { record, previous } = await userDb.transaction('rw', userDb.customCards, async () => {
      const existing = await userDb.customCards.get(compoundKey(collectionName, id));
      if (!existing || existing.pendingDelete) return {};
      const item = stripUndefined(normalize({ ...(existing.data as T), ...updates }));
      const edited = await cacheEditedItem(collectionName, item, userId !== null);
      return { record: edited, previous: existing };
    });
    if (!record || !userId) return;

    const item = record.data as Record<string, unknown>;
    try {
      const ref = doc(db, 'users', userId, collectionName, id);
      const sent = await sendOrLeaveQueued(async () => {
        if (previous.pendingSync && !previous.sent) {
          // The server still lacks changes made offline, or the item itself, so all of it goes.
          await setDoc(ref, item);
        } else {
          // Only the given fields go to the server, normalized as they were cached.
          const changes = Object.fromEntries(Object.keys(updates).map((key) => [key, item[key]]));
          await updateDoc(ref, undefinedToDeleteField(changes));
        }
        await markSyncedIfUnchanged(userDb.customCards, record.compoundKey, record);
      });
      if (!sent) await markUnsent(record.compoundKey);
    } catch (e) {
      console.error(`Failed to update ${collectionName}/${id}:`, e);
      await restoreIfUnchanged(record, previous);
      throw e;
    }
  }

  async function remove(id: string): Promise<void> {
    const userId = getCurrentUserId();
    if (!userId) {
      await removeCacheItem(collectionName, id);
      return;
    }

    const { record, previous } = await markCachePendingDelete(collectionName, id);

    try {
      const ref = doc(db, 'users', userId, collectionName, id);
      await sendOrLeaveQueued(async () => {
        await deleteDoc(ref);
        if (record) await removeIfUnchanged(userDb.customCards, record.compoundKey, record);
        else await removeCacheItem(collectionName, id);
      });
    } catch (e) {
      console.error(`Failed to delete ${collectionName}/${id}:`, e);
      if (record) await restoreIfUnchanged(record, previous);
      throw e;
    }
  }

  /** Firestore sends writes in order, so any already on their way have arrived too once this resolves. */
  async function uploadPending(id: string): Promise<void> {
    const userId = onlineUserId();
    const row = await userDb.customCards.get(compoundKey(collectionName, id));
    if (userId && row?.pendingSync) await uploadRow(userId, row);
  }

  /** A row with changes still to upload stays pending: it is uploaded whole, so it needs these too. */
  async function cacheServerChanges(id: string, changes: Partial<T>): Promise<void> {
    await userDb.transaction('rw', userDb.customCards, async () => {
      const row = await userDb.customCards.get(compoundKey(collectionName, id));
      if (row) await userDb.customCards.put({ ...row, data: { ...(row.data as T), ...changes } });
    });
  }

  return {
    load,
    subscribe,
    add,
    update,
    delete: remove,
    uploadPending,
    cacheServerChanges,
  };
}
