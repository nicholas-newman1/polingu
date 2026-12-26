import { useCallback } from 'react';
import { addVocabularyExamples } from '../lib/storage/vocabularyExamples';
import type { ExampleSentence, VocabularyWord } from '../types/vocabulary';
import { useVocabulary } from './useReviewData';

/**
 * Adds example sentences to a built-in or custom word on the server, then to the app's word
 * list. Resolves to all the examples the word then has, and rejects if they weren't saved.
 */
export function useAddVocabularyExamples() {
  const { setSystemWords, setCustomWords } = useVocabulary();

  return useCallback(
    async (word: VocabularyWord, added: ExampleSentence[]): Promise<ExampleSentence[]> => {
      const examples = await addVocabularyExamples(word, added);
      const withExamples = <W extends VocabularyWord>(words: W[]) =>
        words.map((other) => (other.id === word.id ? { ...other, examples } : other));
      if (word.isCustom) setCustomWords(withExamples);
      else setSystemWords(withExamples);
      return examples;
    },
    [setSystemWords, setCustomWords]
  );
}
