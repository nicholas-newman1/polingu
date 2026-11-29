/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __BUILD_VERSION__: string;
declare const __COMMIT_SHA__: string;

interface ImportMetaEnv {
  /** A registered App Check debug token for dev servers (see src/lib/firebase.ts). */
  readonly VITE_APP_CHECK_DEBUG_TOKEN?: string;
}
