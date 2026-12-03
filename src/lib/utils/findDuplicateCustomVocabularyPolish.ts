import type { VocabularyWord, VocabularyWordId } from '../../types/vocabulary';
import { polishForms, sharesPolishForm } from './aspectPairs';

/**
 * The word in `words` whose Polish matches `polish`, ignoring case and stray spacing. A
 * verb card holding both aspects ("robić / zrobić") matches either aspect, and a new
 * pair matches a card holding either of its aspects.
 */
export function findWordWithSamePolish<W extends Pick<VocabularyWord, 'id' | 'polish'>>(
  words: W[],
  polish: string,
  excludeId?: VocabularyWordId
): W | undefined {
  if (polishForms(polish).length === 0) return undefined;
  return words.find((w) => w.id !== excludeId && sharesPolishForm(w.polish, polish));
}
