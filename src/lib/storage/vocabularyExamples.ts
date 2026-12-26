import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { getCurrentUserId } from '../cachedAuth';
import { contentDb } from '../offlineDb/contentDb';
import { runUserTransaction } from './runUserTransaction';
import type { ExampleSentence, VocabularyWord } from '../../types/vocabulary';

/** Whether a word has an example sentence with both its Polish and its English. */
export function hasExampleSentence({ examples }: Pick<VocabularyWord, 'examples'>): boolean {
  return (examples ?? []).some((ex) => Boolean(ex.polish?.trim() && ex.english?.trim()));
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
    const known = new Set(current.map((ex) => ex.polish?.trim()));
    const next = [...current, ...added.filter((ex) => !known.has(ex.polish.trim()))];
    tx.update(ref, { examples: next });
    return next;
  });
  if (!word.isCustom) await updateCachedWord(word, examples);
  return examples;
}

/** Built-in words load from this cache before they sync, so a reload shows the examples at once. */
async function updateCachedWord({ id }: VocabularyWord, examples: ExampleSentence[]) {
  try {
    await contentDb.vocabulary.update(id, { examples });
  } catch (e) {
    console.error(`Failed to cache the examples of vocabulary/${id}:`, e);
  }
}
