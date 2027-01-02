import { waitForPendingWrites } from 'firebase/firestore';
import { getCurrentUserId } from '../cachedAuth';
import { overConnection } from '../connection';
import { db } from '../firebase';
import { syncAllPendingReviewCards } from '../storage/reviewStorageRegistry';
import { countPendingChanges, syncAllPendingToFirestore } from './userDataWrapper';

const OWN_WRITES_TIMEOUT_MS = 15_000;

/**
 * Resolves once Firestore has sent the writes it was already given. It keeps those in a queue
 * of its own, so a review handed to it just before the connection dropped could otherwise land
 * on top of a newer one of the same card, which this device kept and is about to send.
 */
async function firestoreQueueSent(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Firestore is still sending earlier writes')),
      OWN_WRITES_TIMEOUT_MS
    );
  });
  try {
    await overConnection(() => Promise.race([waitForPendingWrites(db), timeout]));
  } finally {
    clearTimeout(timer);
  }
}

/** Sends every change this device still holds to the learner's account, or as many as it can. */
export async function syncPendingChanges(): Promise<void> {
  if (!getCurrentUserId() || (await countPendingChanges()) === 0) return;
  await firestoreQueueSent();
  await Promise.all([syncAllPendingToFirestore(), syncAllPendingReviewCards()]);
}
