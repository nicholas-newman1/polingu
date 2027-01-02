import { isConnectionError, isOnline, overConnection } from './connection';

/**
 * The cards' audio, kept on this device so it plays without a connection. The service worker
 * plays from these same caches, and adds the clips fetched ahead of a review to them.
 */
const BUILT_IN_CACHE = 'polingu-audio'; // both as in vite.config.ts
const OWN_CACHE = 'polingu-own-audio'; // of the learner's own cards, so it can go when they do
const OWN_AUDIO_ORIGIN = 'https://firebasestorage.googleapis.com';

const LOOKUPS_AT_ONCE = 100;
const DOWNLOADS_AT_ONCE = 10;
/** How many clips go by between reports of the progress, of the thousands there are. */
const REPORT_EVERY = 20;
/** After this many clips in a row can't be had, the rest are left for another time. */
const MAX_FAILURES_IN_A_ROW = 20;
/** Left free on the device, as the learner's reviews have to be saved there too. */
const SPARE_BYTES = 50 * 1024 * 1024;

// Cache keys are written this way, whatever the content's own spelling of the URL.
const toKey = (url: string) => new URL(url, location.href).href;
const withoutQuery = (url: string) => url.split('?')[0];

// --- What is on the device -------------------------------------------------------------

/**
 * The clips known to be on the device, so that a list already downloaded takes no time. Clearing
 * starts a new set, which a count that was still going on then doesn't add to.
 */
let known = new Set<string>();

async function openCaches(): Promise<(key: string) => Cache> {
  const [builtIn, own] = await Promise.all([caches.open(BUILT_IN_CACHE), caches.open(OWN_CACHE)]);
  return (key) => (key.startsWith(OWN_AUDIO_ORIGIN) ? own : builtIn);
}

export async function isAudioSaved(url: string): Promise<boolean> {
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  try {
    const key = toKey(url);
    const cacheOf = await openCaches();
    return (await cacheOf(key).match(key, { ignoreVary: true })) !== undefined;
  } catch {
    return false;
  }
}

export interface SavedAudio {
  count: number;
  bytes: number;
}

/**
 * How many of these clips are on the device, and their size. It looks them up a few at a time:
 * browsers refuse to read a cache of this many files at once, and take longer just to list it.
 */
async function findSaved(keys: string[]): Promise<SavedAudio> {
  const found = known;
  const cacheOf = await openCaches();
  const saved = { count: 0, bytes: 0 };
  const look = async (key: string) => {
    const response = await cacheOf(key).match(key, { ignoreVary: true });
    if (!response) {
      found.delete(key);
      return;
    }
    found.add(key);
    saved.count++;
    saved.bytes += Number(response.headers.get('content-length'));
  };
  for (let i = 0; i < keys.length; i += LOOKUPS_AT_ONCE) {
    await Promise.all(keys.slice(i, i + LOOKUPS_AT_ONCE).map(look));
  }
  return saved;
}

export async function getSavedAudio(urls: string[]): Promise<SavedAudio> {
  try {
    return await findSaved(urls.map(toKey));
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function removeSavedAudio(): Promise<void> {
  await stopDownloadingAudio();
  await Promise.all([caches.delete(BUILT_IN_CACHE), caches.delete(OWN_CACHE)]);
  known = new Set();
  report(NOT_STARTED);
}

/** Removes the audio of a learner's own cards, when they sign out. */
export async function removeOwnAudio(): Promise<void> {
  await stopDownloadingAudio();
  if (!('caches' in globalThis)) return;
  try {
    await caches.delete(OWN_CACHE);
    known = new Set();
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
  /** There is no room for more on the device. */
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
/** The clips that couldn't be had. Only the learner asking again makes the app try them again. */
const unavailable = new Set<string>();
let gaveUp = false;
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
 * connection or the room on the device runs out, and when nobody asked for it (`automatic`) also
 * on mobile data; calling it again goes on from there. A call made while a download runs joins it.
 */
export function downloadAudio(urls: string[], { automatic = false } = {}): Promise<void> {
  running ??= run([...new Set(urls.map(toKey))], automatic).finally(() => {
    running = null;
  });
  return running;
}

async function hasRoom(): Promise<boolean> {
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
  return quota === undefined || usage === undefined || quota - usage > SPARE_BYTES;
}

async function run(wanted: string[], automatic: boolean): Promise<void> {
  if (!automatic) {
    unavailable.clear();
    gaveUp = false;
  }
  const isSettled = (key: string) => known.has(key) || unavailable.has(key);
  if (!isOnline() || wanted.every(isSettled)) return;
  stopped = false;
  try {
    const cacheOf = await openCaches();
    await findSaved(wanted.filter((key) => !known.has(key)));
    const missing = wanted.filter((key) => !isSettled(key));
    const savedBefore = wanted.filter((key) => known.has(key)).length;
    let count = savedBefore;
    let failed = wanted.length - savedBefore - missing.length;
    let failedInARow = 0;
    report({ isRunning: true, saved: count, total: wanted.length, failed, isFull: false });

    const stopAsFull = () => {
      stopped = true;
      report({ isFull: true });
    };
    const downloadNext = async (): Promise<void> => {
      while (missing.length > 0 && !stopped && !(automatic && isMobileData())) {
        const url = missing.shift()!;
        try {
          await overConnection(() => cacheOf(url).add(url));
          known.add(url);
          count++;
          failedInARow = 0;
        } catch (e) {
          if (isConnectionError(e)) {
            stopped = true;
          } else if ((e as Error).name === 'QuotaExceededError') {
            stopAsFull();
          } else {
            console.warn(`Failed to download audio: ${url}`, e);
            unavailable.add(url);
            failed++;
            failedInARow++;
            if (failedInARow >= MAX_FAILURES_IN_A_ROW) stopped = gaveUp = true;
          }
        }
        if ((count + failed) % REPORT_EVERY === 0) {
          report({ saved: count, failed });
          if (!(await hasRoom())) stopAsFull();
        }
      }
    };
    await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, downloadNext));
    report({ saved: count, failed });
    if (savedBefore > 0 && count > savedBefore) await removeReplaced(wanted);
  } catch (e) {
    console.error('Failed to download audio:', e);
  } finally {
    if (download.isRunning) report({ isRunning: false });
  }
}

/** A clip made anew has the same address but for its `?v=`; the one it replaces is never played. */
async function removeReplaced(wanted: string[]): Promise<void> {
  const cache = await caches.open(BUILT_IN_CACHE);
  const current = new Map(wanted.map((key) => [withoutQuery(key), key]));
  for (const { url } of await cache.keys()) {
    const now = current.get(withoutQuery(url));
    if (now && now !== url) await cache.delete(url);
  }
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
  if (!navigator.serviceWorker?.controller || download.isFull || gaveUp) return false;
  const choice = getAudioChoice();
  if (choice === 'off' || isMobileData()) return false;
  if (choice === 'on') return true;
  const isPhone = window.matchMedia('(pointer: coarse)').matches;
  return isSignedIn && (isMobileData() === false || !isPhone);
}
