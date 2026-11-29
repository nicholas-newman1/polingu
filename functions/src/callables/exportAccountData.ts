import { onCall } from 'firebase-functions/https';
import { db } from '../shared/firebase.js';
import {
  NESTED_USER_COLLECTIONS,
  USER_KEYED_COLLECTIONS,
  resolveAccountRequest,
  type AccountRequest,
} from '../shared/accountData.js';

type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };

interface AccountExport {
  exportedAt: string;
  userId: string;
  email: string | null;
  /** Document data keyed by its path under users/{uid}, e.g. `data/appSettings`. */
  documents: Record<string, Plain>;
  /** The learner's documents in uid-keyed top-level collections, keyed by collection. */
  records: Record<string, Plain>;
}

/** Firestore data as JSON, with timestamps as ISO strings. */
function toPlain(value: unknown): Plain {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value !== 'object') return value as Plain;
  if (typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate(): Date }).toDate().toISOString();
  }
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, toPlain(v)]));
}

/**
 * Admin only: returns a copy of everything the app stores in Firestore about a learner, for
 * their data request. The places it reads are in shared/accountData.ts. Uploaded files are
 * not included.
 */
export const exportAccountData = onCall<AccountRequest, Promise<AccountExport>>(async (request) => {
  const { uid, email } = await resolveAccountRequest(request);

  const userRef = db.collection('users').doc(uid);
  const documents: Record<string, Plain> = {};
  const readAll = async (collection: FirebaseFirestore.CollectionReference) => {
    const snap = await collection.get();
    for (const doc of snap.docs) {
      documents[doc.ref.path.slice(userRef.path.length + 1)] = toPlain(doc.data());
    }
    return snap.docs;
  };

  await Promise.all(
    (await userRef.listCollections()).map(async (collection) => {
      const docs = await readAll(collection);
      const nested = NESTED_USER_COLLECTIONS[collection.id] ?? [];
      await Promise.all(
        docs.flatMap((doc) => nested.map((name) => readAll(doc.ref.collection(name))))
      );
    })
  );

  const records: Record<string, Plain> = {};
  for (const collection of USER_KEYED_COLLECTIONS) {
    records[collection] = toPlain((await db.collection(collection).doc(uid).get()).data());
  }

  return { exportedAt: new Date().toISOString(), userId: uid, email, documents, records };
});
