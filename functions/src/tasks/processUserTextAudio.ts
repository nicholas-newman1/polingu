import { onTaskDispatched } from 'firebase-functions/tasks';
import { DEFAULT_BUCKET } from '../shared/config.js';
import { db, storage } from '../shared/firebase.js';
import { openaiApiKey } from '../shared/secrets.js';
import { isKilled } from '../shared/killSwitch.js';
import { isAdmin } from '../shared/auth.js';
import { synthesizeAndTranscribe } from '../shared/textAudio.js';

const MAX_ATTEMPTS = 2;

interface ProcessUserTextAudioTaskData {
  userId: string;
  audioId: string;
  text: string;
}

/** A refusal shown to the learner as-is; running the task again would not change it. */
class RejectedTask extends Error {}

export const processUserTextAudio = onTaskDispatched(
  {
    secrets: [openaiApiKey],
    retryConfig: { maxAttempts: MAX_ATTEMPTS, minBackoffSeconds: 30 },
    rateLimits: { maxConcurrentDispatches: 2 },
    memory: '1GiB',
    timeoutSeconds: 540,
  },
  async (req) => {
    const { userId, audioId, text } = req.data as ProcessUserTextAudioTaskData;
    const audioRef = db.collection('users').doc(userId).collection('audioItems').doc(audioId);
    const finalPath = `audio/users/${userId}/${audioId}/audio.mp3`;

    const removeAudio = async () => {
      try {
        await storage.bucket(DEFAULT_BUCKET).file(finalPath).delete();
      } catch {
        // File might not exist yet
      }
    };
    const itemExists = async () => (await audioRef.get()).exists;

    // Cloud Tasks delivers at least once, and the learner may delete the item before it
    // runs. Either way there is nothing to pay TTS and Whisper for.
    const item = await audioRef.get();
    if (!item.exists) {
      console.log(`User text audio ${audioId} was deleted before processing`);
      return;
    }
    if (item.data()?.status !== 'processing') {
      console.log(`User text audio ${audioId} is already ${item.data()?.status}; nothing to do`);
      return;
    }

    try {
      const userIsAdmin = await isAdmin(userId);
      if (!userIsAdmin && (await isKilled('audio'))) {
        throw new RejectedTask('Audio processing is temporarily unavailable.');
      }

      const { audioBuffer, segments, words, duration } = await synthesizeAndTranscribe(
        text,
        finalPath,
        'audio.mp3'
      );

      if (!(await itemExists())) {
        console.log(`User text audio ${audioId} was deleted while processing`);
        await removeAudio();
        return;
      }

      await audioRef.update({
        fileSize: audioBuffer.length,
        duration,
        storagePath: finalPath,
        status: 'ready',
        transcript: segments,
      });

      console.log(
        `User text audio ${audioId} ready: ${segments.length} segments, ${words.length} words, ${duration}s`
      );
    } catch (error) {
      if (!(await itemExists())) {
        // Deleted mid-run: no one to report to, and no reason to pay for a retry.
        console.log(`User text audio ${audioId} was deleted while processing`);
        await removeAudio();
        return;
      }

      const rejected = error instanceof RejectedTask;
      // retryCount comes from a Cloud Tasks header: 0 on the first attempt.
      const finalAttempt = (req.retryCount ?? 0) >= MAX_ATTEMPTS - 1;
      if (!rejected && !finalAttempt) {
        // Possibly transient: keep the item processing so the retry can still finish it.
        console.warn(`User text audio ${audioId} failed; will retry:`, error);
        throw error;
      }

      const errorMessage = error instanceof Error ? error.message : 'Processing failed';
      console.error(`User text audio processing failed for ${audioId}:`, error);

      await audioRef.update({ status: 'error', error: errorMessage });
      await removeAudio();

      // A rejection is final, so report success to stop Cloud Tasks retrying it.
      if (!rejected) throw error;
    }
  }
);
