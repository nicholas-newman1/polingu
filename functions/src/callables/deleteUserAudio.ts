import { onCall, HttpsError } from 'firebase-functions/https';
import { DEFAULT_BUCKET } from '../shared/config.js';
import { db, storage } from '../shared/firebase.js';
import { AudioItemData } from '../shared/userAudio.js';
import { deleteItemFiles } from '../shared/pendingUpload.js';

interface DeleteAudioRequest {
  audioId: string;
}

export const deleteUserAudio = onCall<DeleteAudioRequest, Promise<{ success: boolean }>>(
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Must be signed in.');
    }

    const userId = request.auth.uid;
    const { audioId } = request.data;

    if (!audioId || typeof audioId !== 'string' || audioId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Audio ID required.');
    }

    const audioRef = db.collection('users').doc(userId).collection('audioItems').doc(audioId);
    const audioDoc = await audioRef.get();

    if (!audioDoc.exists) {
      throw new HttpsError('not-found', 'Audio item not found.');
    }

    const audio = audioDoc.data() as AudioItemData;

    if (audio.userId !== userId) {
      throw new HttpsError('permission-denied', 'Not your audio item.');
    }

    await deleteItemFiles(
      storage.bucket(DEFAULT_BUCKET),
      `audio/users/${userId}`,
      audioId,
      audio.storagePath
    );

    await audioRef.delete();

    return { success: true };
  }
);
