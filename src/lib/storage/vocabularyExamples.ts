import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { getCurrentUserId } from '../cachedAuth';
import { contentDb } from '../offlineDb/contentDb';
import { customVocabularyStorage } from './customVocabulary';
import { runUserTransaction } from './runUserTransaction';
import type { ExampleSentence, VocabularyWord } from '../../types/vocabulary';

/** Whether an example has both its Polish and its English. */
const isComplete = ({ polish, english }: ExampleSentence) =>
  Boolean(polish?.trim() && english?.trim());

export function hasExampleSentence({ examples }: Pick<VocabularyWord, 'examples'>): boolean {
  return (examples ?? []).some(isComplete);
}

function wordRef({ id, isCustom }: VocabularyWord) {
  if (!isCustom) return doc(db, 'vocabulary', String(id));
  const userId = getCurrentUserId();
  if (!userId) throw new Error('Not signed in');
  return doc(db, 'users', userId, 'customVocabulary', String(id));
}

/**
 * Adds example sentences to a built-in or custom word and returns all it then has.
 *
 * They are added to the examples the server has now. A word stores its examples as one list,
 * so saving the list this device last loaded could drop examples added elsewhere since, and
 * the server deletes the sentence cards of dropped examples. A sentence the word already has
 * is left out, so saving again after a lost reply adds nothing twice.
 */
export async function addVocabularyExamples(
  word: VocabularyWord,
  added: ExampleSentence[]
): Promise<ExampleSentence[]> {
  const ref = wordRef(word);
  const examples = await runUserTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new Error(`${ref.path} no longer exists`);
    const current = (snapshot.data().examples ?? []) as ExampleSentence[];
    const known = new Set(current.filter(isComplete).map((ex) => ex.polish.trim()));
    const next = [...current, ...added.filter((ex) => !known.has(ex.polish.trim()))];
    tx.update(ref, { examples: next });
    return next;
  });
  await cacheExamples(word, examples);
  return examples;
}

/** The app loads words from their offline copy before it syncs, so a reload shows the examples at once. */
async function cacheExamples({ id, isCustom }: VocabularyWord, examples: ExampleSentence[]) {
  try {
    if (isCustom) await customVocabularyStorage.cacheServerChanges(String(id), { examples });
    else await contentDb.vocabulary.update(id, { examples });
  } catch (e) {
    console.error(`Failed to cache the examples of word ${id}:`, e);
  }
}
