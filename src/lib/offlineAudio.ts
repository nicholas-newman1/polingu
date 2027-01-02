import { isConnectionError, isOnline, overConnection } from './connection';

/**
 * The cards' audio, kept on this device so it plays without a connection. The service worker
 * plays from this same cache, and adds the clips fetched ahead of a review to it.
 */
const CACHE_NAME = 'polingu-audio'; // as in vite.config.ts
const DOWNLOADS_AT_ONCE = 6;
/** How many clips go by between reports of the progress, of the thousands there are. */
const REPORT_EVERY = 20;

/** Where the audio of learners' own cards is, as opposed to that of the built-in ones. */
const OWN_AUDIO_ORIGIN = 'https://firebasestorage.googleapis.com';

// Cache keys are written this way, whatever the content's own spelling of the URL.
const toKey = (url: string) => new URL(url, location.href).href;
const withoutQuery = (url: string) => url.split('?')[0];

// --- What is on the device -------------------------------------------------------------

/** The clips known to be on the device, so that a list already downloaded takes no time. */
let known = new Set<string>();

async function savedKeys(cache: Cache): Promise<string[]> {
  const keys = (await cache.keys()).map((request) => request.url);
  known = new Set(keys);
  return keys;
}

export async function isAudioSaved(url: string): Promise<boolean> {
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  try {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(url, { ignoreVary: true })) !== undefined;
  } catch {
    return false;
  }
}

export interface SavedAudio {
  /** How many of the wanted clips are on the device. */
  count: number;
  /** The size of every clip there, wanted or not. */
  bytes: number;
}

export async function getSavedAudio(urls: string[]): Promise<SavedAudio> {
  try {
    const cache = await caches.open(CACHE_NAME);
    await savedKeys(cache);
    let bytes = 0;
    for (const response of await cache.matchAll()) {
      // The header avoids reading the body; fall back to it when the header is missing.
      const length = Number(response.headers.get('content-length'));
      bytes += length > 0 ? length : (await response.blob()).size;
    }
    return { count: urls.filter((url) => known.has(toKey(url))).length, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function removeSavedAudio(): Promise<void> {
  await stopDownloadingAudio();
  known.clear();
  await caches.delete(CACHE_NAME);
  report(NOT_STARTED);
}

/** Removes the audio of a learner's own cards, when they sign out. */
export async function removeOwnAudio(): Promise<void> {
  await stopDownloadingAudio();
  if (!('caches' in globalThis)) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    const own = (await savedKeys(cache)).filter((key) => key.startsWith(OWN_AUDIO_ORIGIN));
    await Promise.all(own.map((key) => cache.delete(key)));
    own.forEach((key) => known.delete(key));
  } catch (e) {
    console.error('Failed to remove saved audio:', e);
  }
}

// --- Downloading -----------------------------------------------------------------------

export interface AudioDownload {
  isRunning: boolean;
  /** How many of `total` are on the device. */
  saved: number;
  total: number;
  failed: number;
  /** The browser gave no room for more. */
  isFull: boolean;
}

const NOT_STARTED: AudioDownload = {
  isRunning: false,
  saved: 0,
  total: 0,
  failed: 0,
  isFull: false,
};

// Kept here, not in a page, as the download goes on while the learner moves about the app.
let download = NOT_STARTED;
let running: Promise<void> | null = null;
let stopped = false;
const listeners = new Set<() => void>();

export const getAudioDownload = () => download;

export function subscribeToAudioDownload(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function report(changes: Partial<AudioDownload>) {
  download = { ...download, ...changes };
  for (const listener of [...listeners]) listener();
}

/** Resolves once nothing more is being added. */
async function stopDownloadingAudio(): Promise<void> {
  stopped = true;
  await running;
}

/**
 * Downloads the clips that aren't on the device yet, a few at a time. It ends early when the
 * connection or the room on the device runs out; calling it again goes on from there. A call
 * made while a download runs joins it.
 */
export function downloadAudio(urls: string[]): Promise<void> {
  running ??= run([...new Set(urls.map(toKey))]).finally(() => {
    running = null;
  });
  return running;
}

async function run(wanted: string[]): Promise<void> {
  if (!isOnline() || wanted.every((key) => known.has(key))) return;
  stopped = false;
  try {
    const cache = await caches.open(CACHE_NAME);
    await removeReplaced(cache, await savedKeys(cache), wanted);

    const missing = wanted.filter((key) => !known.has(key));
    let count = wanted.length - missing.length;
    let failed = 0;
    report({ isRunning: true, saved: count, total: wanted.length, failed, isFull: false });

    const downloadNext = async (): Promise<void> => {
      for (let key = missing.shift(); key && !stopped; key = missing.shift()) {
        const url = key;
        try {
          await overConnection(() => cache.add(url));
          known.add(url);
          count++;
        } catch (e) {
          if (isConnectionError(e)) {
            stopped = true;
          } else if ((e as Error).name === 'QuotaExceededError') {
            stopped = true;
            report({ isFull: true });
          } else {
            console.warn(`Failed to download audio: ${url}`, e);
            failed++;
          }
        }
        if ((count + failed) % REPORT_EVERY === 0) report({ saved: count, failed });
      }
    };
    await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, downloadNext));
    report({ saved: count, failed });
  } catch (e) {
    console.error('Failed to download audio:', e);
  } finally {
    if (download.isRunning) report({ isRunning: false });
  }
}

/** A clip made anew has the same address but for its `?v=`; the one it replaces is never played. */
async function removeReplaced(cache: Cache, saved: string[], wanted: string[]): Promise<void> {
  const current = new Map(wanted.map((key) => [withoutQuery(key), key]));
  const replaced = saved.filter((key) => {
    const now = current.get(withoutQuery(key));
    return now !== undefined && now !== key;
  });
  await Promise.all(replaced.map((key) => cache.delete(key)));
}

// --- Downloading without being asked ---------------------------------------------------

const CHOICE_KEY = 'polingu_offline_audio';
type Choice = 'on' | 'off';

/** Remembers that the learner asked for the audio, or cleared it. */
export function rememberAudioChoice(choice: Choice) {
  try {
    localStorage.setItem(CHOICE_KEY, choice);
  } catch {
    // localStorage might be unavailable
  }
}

function getAudioChoice(): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}

/** Whether this is mobile data, or null where the browser doesn't say, as only Android's do. */
function isMobileData(): boolean | null {
  const connection = (
    navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }
  ).connection;
  if (connection?.saveData || connection?.type === 'cellular') return true;
  if (connection?.type === 'wifi' || connection?.type === 'ethernet') return false;
  return null;
}

/**
 * Whether to keep the audio on this device complete without being asked each time. It is well
 * over 100 MB, so it never starts on mobile data, nor on a phone that doesn't say which it is
 * on until the learner has asked for the audio there once.
 */
export function shouldKeepAudio(isSignedIn: boolean): boolean {
  // Without the service worker nothing plays from the cache.
  if (!navigator.serviceWorker?.controller || download.isFull) return false;
  const choice = getAudioChoice();
  if (choice === 'off' || isMobileData()) return false;
  if (choice === 'on') return true;
  const isPhone = window.matchMedia('(pointer: coarse)').matches;
  return isSignedIn && (isMobileData() === false || !isPhone);
}
