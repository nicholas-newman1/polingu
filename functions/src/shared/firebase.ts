import { getApps, initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

if (getApps().length === 0) {
  initializeApp();
}

/**
 * Makes every callable refuse requests without a valid App Check token, so scripts holding
 * a stolen or self-made sign-in can't call them directly. Turn on only once the app sends
 * tokens (APP_CHECK_SITE_KEY in src/lib/firebase.ts) and the App Check console shows
 * verified requests; until then it would refuse every learner.
 */
const ENFORCE_APP_CHECK = false;

setGlobalOptions({ maxInstances: 10, enforceAppCheck: ENFORCE_APP_CHECK });

export const db = getFirestore();
export const storage = getStorage();
