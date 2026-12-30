import { describe, expect, test } from 'vitest';
import { pickPractisedWords } from '../../src/lib/practisedWords';
import type { VocabularyReviewDataStore, VocabularyWord } from '../../src/types/vocabulary';
import { State } from 'ts-fsrs';
import { fsrsCard, inDays } from '../helpers/fsrs';

const word = (id: number, polish = `słowo${id}`): VocabularyWord => ({
  id,
  polish,
  english: `word ${id}`,
});

/** A deck in which each word was last reviewed the given number of days ago. */
const deck = (daysAgo: Record<number, number>): VocabularyReviewDataStore => ({
  cards: Object.fromEntries(
    Object.entries(daysAgo).map(([id, days]) => [
      id,
      {
        wordId: Number(id),
        fsrsCard: fsrsCard(State.Review, inDays(1), { last_review: inDays(-days) }),
      },
    ])
  ),
  reviewedToday: [],
  newCardsToday: [],
  lastReviewDate: '',
});

describe('words for the partner to use', () => {
  test('are ones the learner has reviewed, in either direction', () => {
    const words = [word(1), word(2), word(3)];
    expect(pickPractisedWords(words, [deck({ 1: 2 }), deck({ 3: 5 })]).sort()).toEqual([
      'słowo1',
      'słowo3',
    ]);
    expect(pickPractisedWords(words, [deck({}), deck({})])).toEqual([]);
  });

  test('are six of the forty reviewed last', () => {
    const words = Array.from({ length: 60 }, (_, i) => word(i + 1));
    const reviewed = deck(Object.fromEntries(words.map(({ id }) => [id, Number(id)])));
    for (let i = 0; i < 20; i++) {
      const picked = pickPractisedWords(words, [reviewed]);
      expect(new Set(picked).size).toBe(6);
      for (const polish of picked) expect(Number(polish.slice('słowo'.length))).toBeLessThan(41);
    }
  });

  test('leave out phrases longer than the server takes, and name a word once', () => {
    const words = [word(1, 'kot'), word(2, 'kot'), word(3, 'a'.repeat(41))];
    expect(pickPractisedWords(words, [deck({ 1: 1, 2: 1, 3: 1 })])).toEqual(['kot']);
  });
});
