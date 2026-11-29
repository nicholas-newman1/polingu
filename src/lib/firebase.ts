import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';

const firebaseConfig = {
  apiKey: 'AIzaSyApUI66KSSG7O9X_YpfI1vy7WdRJX7bNns',
  authDomain: 'polish-declension.firebaseapp.com',
  projectId: 'polish-declension',
  storageBucket: 'polish-declension.firebasestorage.app',
  messagingSenderId: '854216965862',
  appId: '1:854216965862:web:5f931eecc636e50f24c527',
};

export const app = initializeApp(firebaseConfig);

/**
 * reCAPTCHA Enterprise site key for App Check, which lets Cloud Functions refuse calls that
 * don't come from this app. Like the API key above it is public. Its allowed domains are the
 * web.app and firebaseapp.com hosts and the phone preview's ngrok host. Enforcement is
 * switched on separately (ENFORCE_APP_CHECK in functions/src/shared/firebase.ts).
 */
const APP_CHECK_SITE_KEY = '6LeRWDcuAAAAADzPGkHAsJZS3WzdeS7FhVsNfyLc';

if (APP_CHECK_SITE_KEY) {
  if (import.meta.env.DEV) {
    // Dev servers are not on the key's domain list. With `true`, the SDK logs a debug token
    // to register under App Check > Manage debug tokens; set VITE_APP_CHECK_DEBUG_TOKEN in
    // .env.local to reuse a registered one.
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APP_CHECK_DEBUG_TOKEN || true;
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const storage = getStorage(app);
export const functions = getFunctions(app);
