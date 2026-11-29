import { getApps, initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

if (getApps().length === 0) {
  initializeApp();
}

/**
 * Makes every callable refuse requests without a valid App Check token, so scripts holding
 * a stolen or self-made sign-in can't call them directly. The app sends tokens via
 * APP_CHECK_SITE_KEY in src/lib/firebase.ts; dev servers need a registered debug token
 * (VITE_APP_CHECK_DEBUG_TOKEN in .env) or every callable refuses them.
 */
const ENFORCE_APP_CHECK = true;

setGlobalOptions({ maxInstances: 10, enforceAppCheck: ENFORCE_APP_CHECK });

export const db = getFirestore();
export const storage = getStorage();
