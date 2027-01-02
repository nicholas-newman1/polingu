import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import checker from 'vite-plugin-checker';
import { VitePWA } from 'vite-plugin-pwa';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { devSignInPlugin } from './scripts/lib/devSignInPlugin.ts';

const uploadSourceMaps = !!process.env.SENTRY_AUTH_TOKEN;

export default defineConfig({
  define: {
    __BUILD_VERSION__: JSON.stringify(process.env.BUILD_NUMBER || 'dev'),
    __COMMIT_SHA__: JSON.stringify(process.env.COMMIT_SHA || 'local'),
  },
  plugins: [
    react(),
    devSignInPlugin(),
    checker({
      typescript: {
        tsconfigPath: './tsconfig.app.json',
      },
      // `npm run build` type-checks with `tsc -b` first; this overlay is for the dev server.
      enableBuild: false,
    }),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          {
            // The built-in cards' audio. Nothing expires, here or below, as
            // src/lib/offlineAudio.ts downloads all of it into these caches for use offline.
            urlPattern: /^https:\/\/storage\.googleapis\.com\/.*\.(mp3|wav)(\?.*)?$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'polingu-audio',
              matchOptions: { ignoreVary: true },
              // `<audio>` asks for parts of a file, and Safari plays only from such a part.
              rangeRequests: true,
            },
          },
          {
            // That of learners' own cards
            urlPattern:
              /^https:\/\/firebasestorage\.googleapis\.com\/.*%2Fcards%2F.*\.(mp3|wav)(\?.*)?$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'polingu-own-audio',
              matchOptions: { ignoreVary: true },
              rangeRequests: true,
            },
          },
          {
            // Cache Google Fonts
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: {
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
            },
          },
        ],
      },
      manifest: {
        name: 'Polingu - Polish Language Learning',
        short_name: 'Polingu',
        description: 'Learn Polish with spaced repetition',
        theme_color: '#c23a22',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/polingu.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
    }),
    // Uploads source maps so Sentry shows readable stack traces, then deletes them so they
    // aren't deployed. Runs only where SENTRY_AUTH_TOKEN is set (the deploy workflow).
    sentryVitePlugin({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: { name: process.env.COMMIT_SHA },
      sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] },
      disable: !uploadSourceMaps,
      telemetry: false,
    }),
  ],
  build: {
    sourcemap: uploadSourceMaps ? 'hidden' : false,
  },
});
