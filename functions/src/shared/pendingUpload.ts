import type { Storage } from 'firebase-admin/storage';
import type { StorageObjectData } from 'firebase-functions/storage';

type Bucket = ReturnType<Storage['bucket']>;

interface PendingUpload {
  filePath: string;
  userId: string;
  itemId: string;
  fileName: string;
  contentType: string | undefined;
  fileSize: number;
}

/**
 * Folders that sit beside items' own folders under `{folder}/users/{userId}/`, so no item
 * may take their name.
 */
const RESERVED_ITEM_IDS = new Set(['pending', 'cards']);

/**
 * Whether a client-chosen item id is safe to use as both a Firestore document id (which
 * may not look like `__name__`) and a Storage folder: the app uses random UUIDs and
 * Firestore auto ids.
 */
export function isValidItemId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id) &&
    !RESERVED_ITEM_IDS.has(id)
  );
}

/** The gRPC status Firestore fails `create()` with when the document exists. */
const ALREADY_EXISTS = 6;

/**
 * Records a failed upload under its item's id, unless an item already exists there. The id
 * comes from the client, so a failed upload must never replace an item another upload made.
 */
export async function recordFailedUpload(
  itemRef: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData
): Promise<void> {
  try {
    await itemRef.create(data);
  } catch (error) {
    if ((error as { code?: unknown }).code === ALREADY_EXISTS) {
      console.warn(`Not recording a failed upload over existing ${itemRef.path}`);
      return;
    }
    throw error;
  }
}

/**
 * Deletes an item's stored file and anything else left in its folder,
 * `{userFolder}/{itemId}/`, such as a file a failed run saved but never recorded. An id
 * that could name another folder only has its recorded file deleted.
 */
export async function deleteItemFiles(
  bucket: Bucket,
  userFolder: string,
  itemId: string,
  storagePath: string | undefined
): Promise<void> {
  if (storagePath) {
    try {
      await bucket.file(storagePath).delete();
    } catch {
      // File might not exist
    }
  }
  if (isValidItemId(itemId)) {
    try {
      await bucket.deleteFiles({ prefix: `${userFolder}/${itemId}/` });
    } catch (error) {
      console.warn(`Failed to clear ${userFolder}/${itemId}/:`, error);
    }
  }
}

/** Parses `{folder}/users/{userId}/pending/{itemId}/{fileName}`; null for any other path. */
export function parsePendingUpload(data: StorageObjectData, folder: string): PendingUpload | null {
  const match = data.name.match(new RegExp(`^${folder}/users/([^/]+)/pending/([^/]+)/(.+)$`));
  if (!match) return null;

  const [, userId, itemId, fileName] = match;
  const fileSize = typeof data.size === 'string' ? parseInt(data.size, 10) : data.size;
  return { filePath: data.name, userId, itemId, fileName, contentType: data.contentType, fileSize };
}
