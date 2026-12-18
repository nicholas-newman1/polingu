import { db } from './firebase.js';
import { MAX_AUDIO_ITEMS_PER_DAY, readDailyAllowance } from './rateLimits.js';

export const MAX_FILE_SIZE_USER_AUDIO = 25 * 1024 * 1024;
export const MAX_DURATION_SECONDS = 600;
const MAX_ITEMS_REGULAR = 1;
export const MAX_TEXT_CHARS_USER = 2000;

/** Where an uploaded item's audio is kept once ready: the upload, re-encoded (reencodeAudio.ts). */
export const storedAudioPath = (userId: string, audioId: string) =>
  `audio/users/${userId}/${audioId}/audio.mp3`;

// Mirrors the client-side check in src/lib/audio/uploadAudio.ts; functions can't import app code.
// fallow-ignore-next-line code-duplication
const ACCEPTED_CONTENT_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
  'audio/flac',
  'audio/x-flac',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
]);

const ACCEPTED_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a']);

function getExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  return lastDot >= 0 ? fileName.slice(lastDot).toLowerCase() : '';
}

export function isAcceptedAudio(contentType: string | undefined, fileName: string): boolean {
  if (contentType && ACCEPTED_CONTENT_TYPES.has(contentType)) return true;
  return ACCEPTED_EXTENSIONS.has(getExtension(fileName));
}

import type { TranscriptSegment } from './transcription.js';

export interface AudioItemData {
  id: string;
  userId: string;
  title: string;
  fileName: string;
  duration: number;
  fileSize: number;
  storagePath: string;
  status: 'processing' | 'ready' | 'error';
  error?: string;
  transcript: TranscriptSegment[];
  createdAt: number;
}

export async function parseAudioDurationSeconds(
  buffer: Buffer,
  mimeType?: string
): Promise<number | null> {
  try {
    const { parseBuffer } = await import('music-metadata');
    const metadata = await parseBuffer(buffer, mimeType ? { mimeType } : undefined, {
      duration: true,
    });
    const duration = metadata.format.duration;
    return typeof duration === 'number' && Number.isFinite(duration) ? duration : null;
  } catch (error) {
    console.warn('Failed to parse audio duration from header:', error);
    return null;
  }
}

/**
 * Saves a new audio item, refusing an id that is already taken. Learners may keep one item
 * at a time and create a few a day, so deleting an item and making another can't run up
 * TTS and Whisper costs without limit; admins are not limited.
 */
export async function reserveUserAudioSlot(
  userId: string,
  audioRef: FirebaseFirestore.DocumentReference,
  data: AudioItemData,
  userIsAdmin: boolean
): Promise<void> {
  await db.runTransaction(async (tx) => {
    if ((await tx.get(audioRef)).exists) {
      throw new Error('This audio item already exists.');
    }

    if (!userIsAdmin) {
      const existing = await tx.get(
        db.collection('users').doc(userId).collection('audioItems').limit(MAX_ITEMS_REGULAR)
      );
      if (existing.size >= MAX_ITEMS_REGULAR) {
        throw new Error('Audio limit reached. Delete your existing audio to create a new one.');
      }
      const allowance = await readDailyAllowance(tx, userId, 'audioItems', MAX_AUDIO_ITEMS_PER_DAY);
      if (allowance.exhausted) {
        throw new Error(
          `Daily audio limit reached. You can create ${MAX_AUDIO_ITEMS_PER_DAY} audio items a day; try again tomorrow.`
        );
      }
      allowance.spend();
    }

    tx.set(audioRef, data);
  });
}
