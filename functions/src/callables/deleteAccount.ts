import { onCall, HttpsError } from 'firebase-functions/https';
import { DEFAULT_BUCKET } from '../shared/config.js';
import { db, storage } from '../shared/firebase.js';
import {
  USER_KEYED_COLLECTIONS,
  resolveAccountRequest,
  userFilePrefixes,
  type AccountRequest,
} from '../shared/accountData.js';

/**
 * Admin only: deletes a learner's account on their request. Removes their files, every
 * document under users/{uid}, their uid-keyed records and the sign-in itself. Built-in
 * content and the shared translation cache hold nothing of theirs and stay. Retrying with
 * the uid finishes a deletion that stopped part-way.
 */
export const deleteAccount = onCall<AccountRequest, Promise<{ uid: string }>>(
  { timeoutSeconds: 300 },
  async (request) => {
    const { uid, admin } = await resolveAccountRequest(request);
    if (admin) {
      throw new HttpsError('failed-precondition', 'Remove the admin claim before deleting.');
    }

    const userRef = db.collection('users').doc(uid);
    const bucket = storage.bucket(DEFAULT_BUCKET);

    await Promise.all(userFilePrefixes(uid).map((prefix) => bucket.deleteFiles({ prefix })));
    await db.recursiveDelete(userRef);

    const { getAuth } = await import('firebase-admin/auth');
    await getAuth()
      .deleteUser(uid)
      .catch((error: { code?: string }) => {
        if (error.code !== 'auth/user-not-found') throw error;
      });

    // The learner's open app may sync a change while the first pass runs, and its ID token
    // keeps passing the rules until it expires, so sweep again.
    await db.recursiveDelete(userRef);
    await Promise.all(
      USER_KEYED_COLLECTIONS.map((collection) => db.collection(collection).doc(uid).delete())
    );

    return { uid };
  }
);
