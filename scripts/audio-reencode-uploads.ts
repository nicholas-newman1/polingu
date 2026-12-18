/**
 * Re-encodes learners' audio uploads stored before transcribeAudio began doing it, so the
 * player shows their real length and seeks to where the transcript says
 * (functions/src/shared/reencodeAudio.ts explains why).
 *
 * Each upload is replaced by a constant-bitrate MP3 at `audio/users/{uid}/{id}/audio.mp3`, the
 * item's storagePath is pointed at it, and the original file is deleted. The new path also makes
 * devices drop the copy of the old file they keep for offline playback. The transcript stays as
 * it is: re-encoding keeps the timeline.
 *
 * Left alone: uploads that are already constant-bitrate MP3s, which browsers play exactly, and
 * items already at that path (text-to-speech items, and anything this script or transcribeAudio
 * has stored).
 *
 * Usage:
 *   npx tsx scripts/audio-reencode-uploads.ts                 # dry run: lists what would change
 *   npx tsx scripts/audio-reencode-uploads.ts --user <email|uid>
 *   npx tsx scripts/audio-reencode-uploads.ts --apply [--user <email|uid>]
 */
import { db } from './firebase-admin.js';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { toPlayableMp3 } from '../functions/src/shared/reencodeAudio.js';
import { storedAudioPath } from '../functions/src/shared/userAudio.js';

const BUCKET = 'polish-declension.firebasestorage.app';

function parseArgs() {
  const args = process.argv.slice(2);
  const userIndex = args.indexOf('--user');
  return {
    apply: args.includes('--apply'),
    user: userIndex >= 0 ? args[userIndex + 1] : undefined,
  };
}

async function resolveUid(user: string): Promise<string> {
  if (!user.includes('@')) return user;
  return (await getAuth().getUserByEmail(user)).uid;
}

const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;

async function main() {
  const { apply, user } = parseArgs();
  const bucket = getStorage().bucket(BUCKET);
  const query = user
    ? db
        .collection('users')
        .doc(await resolveUid(user))
        .collection('audioItems')
    : db.collectionGroup('audioItems');
  // Filtered here: a collection-group query on status would need an index of its own.
  const snapshot = await query.get();

  let changed = 0;
  let kept = 0;
  let failed = 0;
  for (const doc of snapshot.docs) {
    const { userId, storagePath, title, status } = doc.data() as {
      userId: string;
      storagePath?: string;
      title?: string;
      status?: string;
    };
    if (
      status !== 'ready' ||
      !storagePath ||
      !storagePath.startsWith(`audio/users/${userId}/${doc.id}/`)
    )
      continue;
    const target = storedAudioPath(userId, doc.id);
    if (storagePath === target) continue;

    const label = `${userId}/${doc.id} "${title ?? ''}"`;
    try {
      const [original] = await bucket.file(storagePath).download();
      const { audio: encoded, reencoded } = await toPlayableMp3(original);
      if (!reencoded) {
        kept++;
        continue;
      }
      console.log(
        `${label}: ${storagePath} (${kb(original.length)}) -> ${target} (${kb(encoded.length)})`
      );
      changed++;
      if (!apply) continue;

      await bucket.file(target).save(encoded, { contentType: 'audio/mpeg' });
      // Only if the item still points at the file just encoded.
      await db.runTransaction(async (tx) => {
        const current = await tx.get(doc.ref);
        if (current.get('storagePath') !== storagePath) {
          throw new Error('the item changed while it was being re-encoded');
        }
        tx.update(doc.ref, { storagePath: target });
      });
      await bucket.file(storagePath).delete();
    } catch (error) {
      failed++;
      console.error(`${label}: failed:`, error instanceof Error ? error.message : error);
    }
  }

  const verb = apply ? 'Re-encoded' : 'Would re-encode';
  console.log(
    `\n${verb} ${changed} upload(s); kept ${kept} already constant-bitrate; ${failed} failed.`
  );
  if (!apply && changed > 0) console.log('Run again with --apply to make these changes.');
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
