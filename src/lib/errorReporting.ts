import * as Sentry from '@sentry/react';
import type { RootOptions } from 'react-dom/client';

/**
 * Sentry project key for client error reports. Like the Firebase API key it is public: it
 * only lets the app send reports. Reporting stays off while it is empty and on dev servers.
 * Its ingest host must be in connect-src in firebase.json.
 */
const SENTRY_DSN: string =
  'https://85dc672b25e680dc90f01738d4c8c22f@o4512514451570688.ingest.us.sentry.io/4512514461073408';

const enabled = import.meta.env.PROD && SENTRY_DSN !== '';

/**
 * Starts error reporting. Sends error details only: no user details, cookies, headers,
 * request bodies, query strings or local variable values (see the privacy policy).
 */
export function startErrorReporting() {
  if (!enabled) return;
  Sentry.init({
    dsn: SENTRY_DSN,
    release: __COMMIT_SHA__ === 'local' ? undefined : __COMMIT_SHA__,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    // Errors only: no performance tracing or session replays.
    tracesSampleRate: 0,
  });
}

/** createRoot options that report errors no error boundary caught. */
export const rootErrorOptions: RootOptions = enabled
  ? {
      onUncaughtError: Sentry.reactErrorHandler(),
      onRecoverableError: Sentry.reactErrorHandler(),
    }
  : {};

const RELOADED_KEY = 'polingu:reloadedAfterChunkError';

/**
 * After a deploy, an open tab may ask for page code that no longer exists. Reload to pick up
 * the new build instead of showing a blank screen, once per tab so a real outage can't loop;
 * after that the error reaches the error screen and is reported.
 */
export function reloadOnStaleBuild() {
  window.addEventListener('vite:preloadError', (event) => {
    if (sessionStorage.getItem(RELOADED_KEY)) return;
    sessionStorage.setItem(RELOADED_KEY, '1');
    event.preventDefault();
    window.location.reload();
  });
}
