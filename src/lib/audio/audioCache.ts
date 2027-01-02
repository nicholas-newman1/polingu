const DB_NAME = 'polingu-audio-cache';
const DB_VERSION = 1;
const STORE_NAME = 'audio-blobs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * A track's audio kept on the device, with the storage path it was downloaded from. When the
 * server replaces a track's file (re-encoding it, see functions/src/shared/reencodeAudio.ts) the
 * item's storagePath changes, and the copy kept here no longer counts.
 */
interface CachedAudio {
  storagePath: string;
  blob: Blob;
}

function isCachedAudio(value: unknown): value is CachedAudio {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CachedAudio).storagePath === 'string' &&
    'blob' in value
  );
}

/**
 * The audio cached for `audioId`, if it was downloaded from `storagePath`. Entries from before
 * paths were recorded are bare blobs, and miss.
 */
export async function getCachedAudioBlob(
  audioId: string,
  storagePath: string
): Promise<Blob | null> {
  try {
    const db = await openDb();
    // Awaited so a failed read lands in the catch and counts as a miss.
    const entry = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(audioId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return isCachedAudio(entry) && entry.storagePath === storagePath ? entry.blob : null;
  } catch {
    return null;
  }
}

/** The tracks whose audio is on this device, so they play without a connection. */
export async function getSavedTrackIds(): Promise<Set<string>> {
  const db = await openDb();
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return new Set(keys.map(String));
}

export async function cacheAudioBlob(
  audioId: string,
  storagePath: string,
  blob: Blob
): Promise<void> {
  try {
    const db = await openDb();
    const entry: CachedAudio = { storagePath, blob };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(entry, audioId);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch {
    // Silently fail — caching is best-effort
  }
}

export async function removeCachedAudioBlob(audioId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.delete(audioId);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch {
    // Best-effort, like caching
  }
}
