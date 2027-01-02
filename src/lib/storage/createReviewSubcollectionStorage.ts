import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  getDocsFromServer,
  writeBatch,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import { userDb, type ReviewCardCollection, type ReviewCardRecord } from '../offlineDb/userDb';
import {
  markSyncedIfUnchanged,
  PENDING_CLEAR_KEY_PREFIX,
  removeIfUnchanged,
  uploadPendingRows,
} from '../offlineDb/pendingWrites';
import { getCurrentUserId } from '../cachedAuth';
import { isConnectionError, isOnline, overConnection, sendOrLeaveQueued } from '../connection';
import { stripUndefinedDeep } from './firestoreUtils';
import { runUserTransaction } from './runUserTransaction';
import type { Card as FSRSCard } from 'ts-fsrs';

/**
 * Per-card subcollection storage for review data.
 *
 * Data model:
 *   - Firestore:  users/{uid}/{collectionName}/{cardId}
 *   - IndexedDB:  reviewCards table, one row per card, keyed by `${collection}:${cardId}`
 *
 * Each save diffs the new card map against the previous map (by reference equality
 * for unchanged cards) and only issues per-card writes/deletes for the deltas.
 *
 * Reads are cache-first so the UI paints instantly and works offline. Firestore
 * remains the source of truth, so `refreshFromFirestore` must be called in the
 * background after load to pull in reviews made on other devices. That pull has
 * to come from the server: the Firestore SDK keeps its own persistent cache, and
 * a snapshot served from it only reflects what this device already knew.
 */

/** Sync operations that are independent of the card type, so all collections can be driven together. */
export interface ReviewSubcollectionSync {
  refreshFromFirestore(): Promise<void>;
  syncPendingCards(): Promise<void>;
}

export interface ReviewSubcollectionStorage<TCard> extends ReviewSubcollectionSync {
  loadCards(): Promise<Record<string, TCard>>;
  saveCardsDiff(prev: Record<string, TCard> | null, next: Record<string, TCard>): Promise<void>;
  clearAllCards(): Promise<void>;
}

type ReviewCardData = { fsrsCard: FSRSCard };

/** A card ready for Firestore, which rejects undefined fields (a card never rated has no last_review). */
function serialize<TCard extends ReviewCardData>(card: TCard): unknown {
  const { due, last_review } = card.fsrsCard;
  return stripUndefinedDeep({
    ...card,
    fsrsCard: {
      ...card.fsrsCard,
      due: due instanceof Date ? due.toISOString() : due,
      last_review: last_review instanceof Date ? last_review.toISOString() : last_review,
    },
  });
}

function deserialize<TCard extends ReviewCardData>(raw: unknown): TCard {
  const card = raw as TCard;
  if (card?.fsrsCard) {
    if (card.fsrsCard.due) card.fsrsCard.due = new Date(card.fsrsCard.due);
    if (card.fsrsCard.last_review) {
      card.fsrsCard.last_review = new Date(card.fsrsCard.last_review);
    }
  }
  return card;
}

function compoundKey(collectionName: ReviewCardCollection, cardId: string): string {
  return `${collectionName}:${cardId}`;
}

/**
 * When a card was last rated, in epoch ms, read from the serialized form every
 * card type shares. Used to decide which side of a conflict is newer; cards that
 * have never been rated return 0 so any rated copy beats them.
 */
function lastRatedAt(raw: unknown): number {
  if (typeof raw !== 'object' || raw === null) return 0;
  const lastReview = (raw as { fsrsCard?: { last_review?: unknown } }).fsrsCard?.last_review;

  if (typeof lastReview === 'string') {
    const parsed = Date.parse(lastReview);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (lastReview instanceof Date) return lastReview.getTime();
  if (typeof (lastReview as { toMillis?: () => number })?.toMillis === 'function') {
    return (lastReview as { toMillis: () => number }).toMillis();
  }
  return 0;
}

async function readCachedCardEntries<TCard extends ReviewCardData>(
  collectionName: ReviewCardCollection
): Promise<Record<string, TCard>> {
  const rows = await userDb.reviewCards.where('collection').equals(collectionName).toArray();
  const result: Record<string, TCard> = {};
  for (const row of rows) {
    if (row.pendingDelete) continue;
    result[row.cardId] = deserialize<TCard>(row.data);
  }
  return result;
}

export function createReviewSubcollectionStorage<TCard extends ReviewCardData>(
  collectionName: ReviewCardCollection
): ReviewSubcollectionStorage<TCard> {
  const pendingClearKey = `${PENDING_CLEAR_KEY_PREFIX}${collectionName}`;

  async function loadCards(): Promise<Record<string, TCard>> {
    const userId = getCurrentUserId();
    if (!userId) return {};

    const cached = await readCachedCardEntries<TCard>(collectionName);
    if (Object.keys(cached).length > 0) return cached;

    if (!isOnline()) return cached;

    try {
      await refreshFromFirestore();
    } catch {
      // Nothing cached locally and the server is unreachable, so fall back to
      // whatever the Firestore SDK has. There is no local data to clobber here.
      try {
        const startedAt = Date.now();
        const snapshot = await overConnection(() =>
          getDocs(collection(db, 'users', userId, collectionName))
        );
        await applySnapshot(snapshot, startedAt);
      } catch (e) {
        if (!isConnectionError(e))
          console.error(`Failed to load ${collectionName} from Firestore:`, e);
        return cached;
      }
    }

    return readCachedCardEntries<TCard>(collectionName);
  }

  /**
   * Replace the local cache with the server's copy so reviews made on other
   * devices show up here. Rows that still hold unsynced local changes are left
   * alone, as are rows written while the fetch was in flight.
   */
  async function applySnapshot(
    snapshot: QuerySnapshot<DocumentData>,
    startedAt: number
  ): Promise<void> {
    const localRows = await userDb.reviewCards.where('collection').equals(collectionName).toArray();
    const protectedKeys = new Set(
      localRows
        .filter((r) => r.pendingSync === 1 || r.pendingDelete === 1 || r.lastModified > startedAt)
        .map((r) => r.compoundKey)
    );

    const serverKeys = new Set<string>();
    const records: ReviewCardRecord[] = [];
    for (const d of snapshot.docs) {
      const key = compoundKey(collectionName, d.id);
      serverKeys.add(key);
      if (protectedKeys.has(key)) continue;
      records.push({
        compoundKey: key,
        collection: collectionName,
        cardId: d.id,
        data: d.data(),
        lastModified: startedAt,
        pendingSync: 0,
        pendingDelete: 0,
      });
    }

    const removedKeys = localRows
      .filter((r) => !serverKeys.has(r.compoundKey) && !protectedKeys.has(r.compoundKey))
      .map((r) => r.compoundKey);

    await userDb.transaction('rw', userDb.reviewCards, async () => {
      if (removedKeys.length > 0) await userDb.reviewCards.bulkDelete(removedKeys);
      if (records.length > 0) await userDb.reviewCards.bulkPut(records);
    });
  }

  /**
   * Throws when the server cannot be reached, rather than quietly applying a
   * cached snapshot, so callers can leave the existing cache in place and retry.
   */
  async function refreshFromFirestore(): Promise<void> {
    const userId = getCurrentUserId();
    if (!userId || !isOnline()) return;
    // The server still holds the cards a queued reset will delete; applying
    // them now would bring the reset progress back.
    if (await userDb.userData.get(pendingClearKey)) return;

    const startedAt = Date.now();
    const snapshot = await overConnection(() =>
      getDocsFromServer(collection(db, 'users', userId, collectionName))
    );
    if (snapshot.metadata.fromCache) return;

    await applySnapshot(snapshot, startedAt);
  }

  /**
   * Retry card writes that never reached Firestore, e.g. reviews done offline.
   * Without this they would stay in the local cache forever and never reach
   * the user's other devices.
   *
   * A pending row can be arbitrarily old, so it must not overwrite a review the
   * user has since done elsewhere. Each push compares the two copies and yields
   * to the server when the server's rating is newer; the row then stops being
   * pending so the next refresh can replace it.
   */
  async function syncPendingCards(): Promise<void> {
    const userId = getCurrentUserId();
    if (!userId || !isOnline()) return;

    try {
      await overConnection(() => syncPendingClear(userId));
    } catch (e) {
      if (isConnectionError(e)) return;
      console.error(`Failed to sync the reset of ${collectionName}:`, e);
      return;
    }

    const rows = await userDb.reviewCards.where('collection').equals(collectionName).toArray();
    const pendingKeys = rows.filter((r) => r.pendingSync === 1).map((r) => r.compoundKey);

    await uploadPendingRows(userDb.reviewCards, pendingKeys, async (row) => {
      const ref = doc(db, 'users', userId, collectionName, row.cardId);
      if (row.pendingDelete === 1) {
        await deleteDoc(ref);
        await removeIfUnchanged(userDb.reviewCards, row.compoundKey, row);
        return;
      }

      const localRatedAt = lastRatedAt(row.data);
      const serverWins = await runUserTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists() && lastRatedAt(snap.data()) > localRatedAt) return true;
        tx.set(ref, row.data as object);
        return false;
      });

      const synced = await markSyncedIfUnchanged(userDb.reviewCards, row.compoundKey, row);
      if (synced && serverWins) {
        await userDb.reviewCards.update(row.compoundKey, { lastModified: 0 });
      }
    });
  }

  async function upsertCard(cardId: string, card: TCard): Promise<void> {
    const userId = getCurrentUserId();
    if (!userId) return;

    const serialized = serialize(card);
    const record: ReviewCardRecord = {
      compoundKey: compoundKey(collectionName, cardId),
      collection: collectionName,
      cardId,
      data: serialized,
      lastModified: Date.now(),
      pendingSync: 1,
      pendingDelete: 0,
    };
    await userDb.reviewCards.put(record);

    try {
      await sendOrLeaveQueued(async () => {
        const ref = doc(db, 'users', userId, collectionName, cardId);
        await setDoc(ref, serialized as object);
        await markSyncedIfUnchanged(userDb.reviewCards, record.compoundKey, record);
      });
    } catch (e) {
      console.error(`Failed to sync ${collectionName}/${cardId}:`, e);
      throw e;
    }
  }

  async function deleteCardById(cardId: string): Promise<void> {
    const userId = getCurrentUserId();
    const key = compoundKey(collectionName, cardId);

    if (!userId) {
      await userDb.reviewCards.delete(key);
      return;
    }

    const queued = await userDb.transaction('rw', userDb.reviewCards, async () => {
      const existing = await userDb.reviewCards.get(key);
      if (!existing) return undefined;
      const record = { ...existing, pendingDelete: 1, pendingSync: 1, lastModified: Date.now() };
      await userDb.reviewCards.put(record);
      return record;
    });

    try {
      await sendOrLeaveQueued(async () => {
        await deleteDoc(doc(db, 'users', userId, collectionName, cardId));
        if (queued) await removeIfUnchanged(userDb.reviewCards, key, queued);
      });
    } catch (e) {
      console.error(`Failed to delete ${collectionName}/${cardId}:`, e);
      throw e;
    }
  }

  async function saveCardsDiff(
    prev: Record<string, TCard> | null,
    next: Record<string, TCard>
  ): Promise<void> {
    const upserts: Array<Promise<void>> = [];
    const deletes: Array<Promise<void>> = [];

    for (const [id, card] of Object.entries(next)) {
      if (!prev || prev[id] !== card) {
        upserts.push(upsertCard(id, card));
      }
    }

    if (prev) {
      for (const id of Object.keys(prev)) {
        if (!(id in next)) {
          deletes.push(deleteCardById(id));
        }
      }
    }

    await Promise.all([...upserts, ...deletes]);
  }

  async function clearLocalCards(): Promise<void> {
    const cachedRows = await userDb.reviewCards
      .where('collection')
      .equals(collectionName)
      .toArray();
    await userDb.reviewCards.bulkDelete(cachedRows.map((r) => r.compoundKey));
  }

  /**
   * Deletes the cards on the server that were last rated by `ratedUpTo`, in batches under
   * Firestore's 500-write limit.
   */
  async function deleteServerCards(userId: string, ratedUpTo: number): Promise<void> {
    const snapshot = await getDocs(collection(db, 'users', userId, collectionName));
    const docs = snapshot.docs.filter((d) => lastRatedAt(d.data()) <= ratedUpTo);
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + 400)) batch.delete(d.ref);
      await batch.commit();
    }
  }

  /**
   * Finish a reset done without a connection: delete the cards on the server that were rated
   * before the reset. Cards rated since (on any device) are kept.
   */
  async function syncPendingClear(userId: string): Promise<void> {
    const marker = await userDb.userData.get(pendingClearKey);
    if (!marker) return;
    const { clearedAt } = marker.data as { clearedAt: number };
    await deleteServerCards(userId, clearedAt);
    await removeIfUnchanged(userDb.userData, pendingClearKey, marker);
  }

  /**
   * Firestore is emptied before the local cache so a background refresh landing
   * mid-clear cannot resurrect the cards it is still able to read. Without a
   * connection, the reset is queued and finished by syncPendingCards; until then
   * refreshes leave the (now empty) cache alone.
   */
  async function clearAllCards(): Promise<void> {
    const userId = getCurrentUserId();

    if (!userId) {
      await clearLocalCards();
      return;
    }

    const clearedAt = Date.now();
    try {
      await overConnection(() => deleteServerCards(userId, clearedAt));
      await userDb.userData.delete(pendingClearKey);
    } catch (e) {
      if (!isConnectionError(e)) {
        console.error(`Failed to clear ${collectionName} from Firestore:`, e);
        throw e;
      }
      await userDb.userData.put({
        key: pendingClearKey,
        data: { clearedAt },
        lastModified: clearedAt,
        pendingSync: 0,
      });
    }
    await clearLocalCards();
  }

  return { loadCards, saveCardsDiff, clearAllCards, refreshFromFirestore, syncPendingCards };
}
