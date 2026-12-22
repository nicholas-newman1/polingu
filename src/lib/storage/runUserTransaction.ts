import { runTransaction, type Transaction } from 'firebase/firestore';
import { auth, db } from '../firebase';

/**
 * `runTransaction` that always settles.
 *
 * The SDK fetches the learner's ID token for each transaction. When the token has
 * expired and refreshing it fails (typically the network dropped while the tab sat
 * idle), the SDK's retry check doesn't recognise the `auth/...` error code and
 * throws an internal assertion from inside its own error handler. The promise from
 * `runTransaction` then never resolves or rejects, so the sync loop awaiting it
 * stalls until the page is reloaded.
 *
 * Asking for the token first makes that failure an ordinary rejection the caller
 * can catch. It costs nothing while the token is still valid.
 */
export async function runUserTransaction<T>(
  updateFunction: (tx: Transaction) => Promise<T>
): Promise<T> {
  await auth.currentUser?.getIdToken();
  return runTransaction(db, updateFunction);
}
