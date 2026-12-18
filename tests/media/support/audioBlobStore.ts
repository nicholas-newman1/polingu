/**
 * Direct access to the app's IndexedDB audio blob cache (src/lib/audio/audioCache.ts),
 * through a connection of its own, for resetting and inspecting it in tests.
 */
const DB_NAME = 'polingu-audio-cache';
const STORE_NAME = 'audio-blobs';

function openStore() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Empties the audio blob cache, creating it first if no test has opened it yet. */
export async function clearAudioBlobStore() {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Stores `value` under `key` as is, like an entry an older version of the app wrote. */
export async function putInAudioBlobStore(key: string, value: unknown) {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The keys of every entry in the audio blob cache. */
export async function audioBlobStoreKeys(): Promise<IDBValidKey[]> {
  const db = await openStore();
  try {
    return await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
