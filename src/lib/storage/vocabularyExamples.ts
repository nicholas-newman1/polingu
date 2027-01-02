import { doc, updateDoc, type Transaction } from 'firebase/firestore';
import { db } from '../firebase';
import { getCurrentUserId } from '../cachedAuth';
import { overConnection } from '../connection';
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

/**
 * The word's document on the server. Changes to a custom word still waiting on this device
 * are uploaded first: the server may lack examples they added, or even the word.
 */
async function syncedWordRef({ id, isCustom }: VocabularyWord) {
  if (!isCustom) return doc(db, 'vocabulary', String(id));
  const userId = getCurrentUserId();
  if (!userId) throw new Error('Not signed in');
  await customVocabularyStorage.uploadPending(String(id));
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
  const ref = await overConnection(() => syncedWordRef(word));
  const save = async (tx: Transaction) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new Error(`${ref.path} no longer exists`);
    const current = (snapshot.data().examples ?? []) as ExampleSentence[];
    const known = new Set(current.filter(isComplete).map((ex) => ex.polish.trim()));
    const next = [...current, ...added.filter((ex) => !known.has(ex.polish.trim()))];
    tx.update(ref, { examples: next });
    return next;
  };
  const examples = await overConnection(() => runUserTransaction(save));
  await cacheChanges(word, { examples });
  return examples;
}

/** Records whether a built-in or custom word is to be left without example sentences. */
export async function setExamplesSkipped(
  word: VocabularyWord,
  examplesSkipped: boolean
): Promise<void> {
  await overConnection(async () => updateDoc(await syncedWordRef(word), { examplesSkipped }));
  await cacheChanges(word, { examplesSkipped });
}

/** The app loads words from their offline copy before it syncs, so a reload shows the changes at once. */
async function cacheChanges(
  { id, isCustom }: VocabularyWord,
  changes: Pick<VocabularyWord, 'examples' | 'examplesSkipped'>
) {
  try {
    if (isCustom) await customVocabularyStorage.cacheServerChanges(String(id), changes);
    else await contentDb.vocabulary.update(id, changes);
  } catch (e) {
    console.error(`Failed to cache the changes to word ${id}:`, e);
  }
}
