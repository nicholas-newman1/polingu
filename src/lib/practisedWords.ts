import type { VocabularyReviewDataStore, VocabularyWord } from '../types/vocabulary';
import shuffleArray from './utils/shuffleArray';

/** Must stay within MAX_WORDS and MAX_WORD_LENGTH in functions/src/shared/conversation.ts. */
const WORD_COUNT = 6;
const MAX_WORD_LENGTH = 40;

/** How many of the latest words to choose from, so conversations don't all use the same ones. */
const RECENT_WORDS = 40;

/** A few of the words the learner reviewed most recently, in Polish. */
export function pickPractisedWords(
  words: VocabularyWord[],
  stores: VocabularyReviewDataStore[]
): string[] {
  const lastReviewed = (word: VocabularyWord) =>
    Math.max(
      ...stores.map((store) => {
        const reviewed = store.cards[String(word.id)]?.fsrsCard.last_review;
        return reviewed ? new Date(reviewed).getTime() : 0;
      })
    );

  const recent = words
    .filter((word) => word.polish.trim() && word.polish.length <= MAX_WORD_LENGTH)
    .map((word) => ({ polish: word.polish.trim(), reviewed: lastReviewed(word) }))
    .filter(({ reviewed }) => reviewed > 0)
    .sort((a, b) => b.reviewed - a.reviewed)
    .slice(0, RECENT_WORDS)
    .map(({ polish }) => polish);

  return shuffleArray([...new Set(recent)]).slice(0, WORD_COUNT);
}
