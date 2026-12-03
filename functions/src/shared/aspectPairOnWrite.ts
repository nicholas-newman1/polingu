import type {
  CollectionReference,
  DocumentData,
  DocumentReference,
} from 'firebase-admin/firestore';
import { db } from './firebase.js';
import {
  conjugationHint,
  findAspectPair,
  holdsTwoForms,
  looksLikeInfinitive,
  type AspectPairAnswer,
} from './aspectPair.js';

interface AspectPairTarget {
  ref: DocumentReference;
  /** Collections whose cards would duplicate the new pair (built-in, and the learner's own). */
  duplicatesIn: CollectionReference[];
  /** Used in log lines, e.g. "vocabulary/123". */
  describe: string;
}

/** Whether this write should look for an aspect pair: a new word, or one just marked a verb. */
export function wantsAspectPair(
  before: DocumentData | undefined,
  after: DocumentData | undefined
): boolean {
  if (!after || after.aspectPairChecked) return false;
  const polish = typeof after.polish === 'string' ? after.polish : '';
  if (!polish || holdsTwoForms(polish) || !looksLikeInfinitive(polish)) return false;
  if (!before) return true;
  return before.partOfSpeech !== 'verb' && after.partOfSpeech === 'verb';
}

/** The notes to save with the hint on top, or undefined when they already show it. */
function notesWithHint(notes: unknown, hint: string | null): string | undefined {
  const text = typeof notes === 'string' ? notes.trim() : '';
  if (!hint || text.split('\n').includes(hint)) return undefined;
  return text ? `${hint}\n${text}` : hint;
}

async function findDuplicate(
  target: AspectPairTarget,
  forms: string[]
): Promise<string | undefined> {
  for (const collection of target.duplicatesIn) {
    const snap = await collection.where('polish', 'in', forms).get();
    const other = snap.docs.find((d) => d.ref.path !== target.ref.path);
    if (other) return other.ref.path;
  }
  return undefined;
}

/**
 * Safety net behind the Add dialog's suggestion: gives a new verb card its aspect pair
 * ("robić" becomes "robić / zrobić") unless another card already holds either aspect, and
 * puts the ja / ty forms of its verbs at the top of its notes. Marks the card checked either
 * way, so it is looked at once. Callers limit who reaches this, since it may call the model.
 */
export async function addAspectPairOnWrite(
  before: DocumentData | undefined,
  after: DocumentData | undefined,
  target: AspectPairTarget
): Promise<void> {
  if (!wantsAspectPair(before, after)) return;
  const polish = String(after!.polish);

  let answer: AspectPairAnswer;
  try {
    answer = await findAspectPair(polish, String(after!.english ?? ''));
  } catch (error) {
    console.error(`Aspect pair lookup failed for ${target.describe}:`, error);
    return;
  }

  const update: Record<string, unknown> = { aspectPairChecked: true };
  if (answer.isVerb) update.partOfSpeech = 'verb';
  if (answer.pair) {
    const { imperfective, perfective, combined } = answer.pair;
    const duplicate = await findDuplicate(target, [imperfective, perfective, combined]);
    if (duplicate) {
      console.warn(`Not pairing ${target.describe}: ${duplicate} already holds "${combined}"`);
    } else {
      update.polish = combined;
    }
  }
  const hint = conjugationHint(String(update.polish ?? polish), answer.forms);

  try {
    await db.runTransaction(async (tx) => {
      const current = (await tx.get(target.ref)).data();
      // Leave it alone if it was deleted, edited or handled meanwhile.
      if (!current || current.polish !== polish || current.aspectPairChecked) return;
      const notes = notesWithHint(current.notes, hint);
      tx.update(target.ref, notes ? { ...update, notes } : update);
    });
    if (update.polish) console.log(`Paired ${target.describe}: "${polish}" → "${update.polish}"`);
  } catch (error) {
    console.error(`Failed to save the aspect pair for ${target.describe}:`, error);
  }
}
