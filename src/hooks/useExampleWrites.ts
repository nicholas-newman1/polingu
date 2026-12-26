import { useMemo } from 'react';
import { addVocabularyExamples, setExamplesSkipped } from '../lib/storage/vocabularyExamples';
import type { ExampleSentence, VocabularyWord } from '../types/vocabulary';
import { useVocabulary } from './useReviewData';

/**
 * Saves changes to the example sentences of a built-in or custom word, then makes them in the
 * app's word list. A change that wasn't saved is rejected, and leaves the list alone.
 */
export function useExampleWrites() {
  const { setSystemWords, setCustomWords } = useVocabulary();

  return useMemo(() => {
    const changeInList = (word: VocabularyWord, changes: Partial<VocabularyWord>) => {
      const change = <W extends VocabularyWord>(words: W[]) =>
        words.map((other) => (other.id === word.id ? { ...other, ...changes } : other));
      if (word.isCustom) setCustomWords(change);
      else setSystemWords(change);
    };

    return {
      /** Resolves to all the examples the word then has. */
      add: async (word: VocabularyWord, added: ExampleSentence[]): Promise<ExampleSentence[]> => {
        const examples = await addVocabularyExamples(word, added);
        changeInList(word, { examples });
        return examples;
      },
      setSkipped: async (word: VocabularyWord, skipped: boolean): Promise<void> => {
        await setExamplesSkipped(word, skipped);
        changeInList(word, { examplesSkipped: skipped });
      },
    };
  }, [setSystemWords, setCustomWords]);
}
