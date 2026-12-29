import { beforeEach, describe, expect, test } from 'vitest';
import { createEmptyCard, Rating, type Card } from 'ts-fsrs';
import formatInterval from '../../src/lib/fsrsUtils/formatInterval';
import getNextIntervals from '../../src/lib/fsrsUtils/getNextIntervals';
import rateCard from '../../src/lib/fsrsUtils/rateCard';
import recallChance from '../../src/lib/fsrsUtils/recallChance';
import forgetCard from '../../src/lib/fsrsUtils/forgetCard';
import isDue from '../../src/lib/fsrsUtils/isDue';
import getReviewBucket from '../../src/lib/fsrsUtils/getReviewBucket';
import { DAY, freezeTime, graduated, inMinutes, learning, NOW, State } from './fixtures';
import { fsrsCard } from '../helpers/fsrs';

beforeEach(() => freezeTime());

const dueIn = (ms: number) => fsrsCard(State.Review, new Date(NOW.getTime() + ms));
const MINUTE = 60_000;
/** Due dates come back from storage as ISO strings until deserialised. */
const withStringDue = (card: Card, due: Date) =>
  ({ ...card, due: due.toISOString() }) as unknown as Card;
const HOUR = 60 * MINUTE;

describe('formatInterval', () => {
  test.each([
    ['already overdue', -3 * DAY, '<1m'],
    ['due now', 0, '<1m'],
    ['29 seconds', 29_000, '<1m'],
    ['31 seconds, rounded up', 31_000, '1m'],
    ['10 minutes', 10 * MINUTE, '10m'],
    ['59 minutes', 59 * MINUTE, '59m'],
    ['59 minutes 40 seconds, rounded up', 59 * MINUTE + 40_000, '1h'],
    ['5 hours', 5 * HOUR, '5h'],
    ['23 hours', 23 * HOUR, '23h'],
    ['23 hours 40 minutes, rounded up', 23 * HOUR + 40 * MINUTE, '1d'],
    ['36 hours, rounded up', 36 * HOUR, '2d'],
    ['8 days', 8 * DAY, '8d'],
    ['a year', 365 * DAY, '365d'],
  ])('%s shows as %s', (_, ms, expected) => {
    expect(formatInterval(dueIn(ms), NOW)).toBe(expected);
  });

  test('reads a due date stored as a string, as it comes back from storage', () => {
    const card = withStringDue(dueIn(0), new Date(NOW.getTime() + 3 * DAY));
    expect(formatInterval(card, NOW)).toBe('3d');
  });

  test('measures from the current time by default', () => {
    expect(formatInterval(dueIn(2 * HOUR))).toBe('2h');
  });
});

describe('getNextIntervals', () => {
  test('for a new card, shows the learning steps and the first graduating interval', () => {
    expect(getNextIntervals(createEmptyCard(NOW), NOW)).toEqual({
      [Rating.Again]: '1m',
      [Rating.Hard]: '6m',
      [Rating.Good]: '10m',
      [Rating.Easy]: '8d',
    });
  });

  test('for a due review, Again relearns in minutes and the others grow with the rating', () => {
    const intervals = getNextIntervals(graduated(0), NOW);
    const days = (label: string) => Number(label.replace('d', ''));

    expect(intervals[Rating.Again]).toBe('10m');
    expect(intervals[Rating.Hard]).toMatch(/^\d+d$/);
    expect(days(intervals[Rating.Hard])).toBeLessThan(days(intervals[Rating.Good]));
    expect(days(intervals[Rating.Good])).toBeLessThan(days(intervals[Rating.Easy]));
  });

  test('matches the due date each rating would actually schedule', () => {
    const card = graduated(-2);
    const intervals = getNextIntervals(card, NOW);
    for (const rating of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const) {
      expect(intervals[rating]).toBe(
        formatInterval(rateCard({ fsrsCard: card }, rating, NOW).fsrsCard, NOW)
      );
    }
  });
});

describe('a target recall', () => {
  test('without one, cards are scheduled for the 90% FSRS uses', () => {
    expect(getNextIntervals(graduated(0), NOW)).toEqual(getNextIntervals(graduated(0), NOW, 0.9));
  });

  test('a lower one brings a card back later, without changing what FSRS knows about it', () => {
    const card = { fsrsCard: graduated(0) };
    const usual = rateCard(card, Rating.Good, NOW).fsrsCard;
    const relaxed = rateCard(card, Rating.Good, NOW, 0.85).fsrsCard;

    expect(relaxed.due.getTime()).toBeGreaterThan(usual.due.getTime());
    expect(relaxed.stability).toBe(usual.stability);
    expect(recallChance(relaxed, relaxed.due)).toBeCloseTo(0.85, 2);
    expect(recallChance(usual, usual.due)).toBeCloseTo(0.9, 2);
  });

  test('the intervals on the rating buttons follow it', () => {
    const card = graduated(-2);
    const intervals = getNextIntervals(card, NOW, 0.85);
    for (const rating of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const) {
      const rated = rateCard({ fsrsCard: card }, rating, NOW, 0.85).fsrsCard;
      expect(intervals[rating]).toBe(formatInterval(rated, NOW));
    }
  });
});

describe('recallChance', () => {
  test('starts at certain, reaches 90% after the card’s stability, and keeps falling', () => {
    const card = fsrsCard(State.Review, NOW, { stability: 10, last_review: NOW });
    const after = (days: number) => recallChance(card, new Date(NOW.getTime() + days * DAY));

    expect(after(0)).toBe(1);
    expect(after(10)).toBeCloseTo(0.9, 5);
    expect(after(0.5)).toBeLessThan(1);
    expect(after(60)).toBeLessThan(after(20));
  });

  test('a clock set back since the last review does not raise it above certain', () => {
    const card = fsrsCard(State.Review, NOW, { last_review: new Date(NOW.getTime() + DAY) });
    expect(recallChance(card, NOW)).toBe(1);
  });
});

describe('rateCard', () => {
  test('returns new review data with the rated card, keeping the other fields', () => {
    const before: { wordId: string; note: string; fsrsCard: Card } = {
      wordId: 'custom_1',
      note: 'kept',
      fsrsCard: createEmptyCard(NOW),
    };
    const after = rateCard(before, Rating.Good, NOW);

    expect(after.wordId).toBe('custom_1');
    expect(after.note).toBe('kept');
    expect(after.fsrsCard.state).toBe(State.Learning);
    expect(after.fsrsCard.due).toEqual(inMinutes(10));
    expect(after).not.toHaveProperty('log');
    expect(before.fsrsCard.state).toBe(State.New);
  });

  test('a new card rated Easy graduates straight away', () => {
    const after = rateCard({ fsrsCard: createEmptyCard(NOW) }, Rating.Easy, NOW);
    expect(after.fsrsCard.state).toBe(State.Review);
    expect(after.fsrsCard.due.getTime() - NOW.getTime()).toBe(8 * DAY);
  });

  test('a review card rated Again lapses into relearning', () => {
    const after = rateCard({ fsrsCard: graduated(-1) }, Rating.Again, NOW);
    expect(after.fsrsCard.state).toBe(State.Relearning);
    expect(after.fsrsCard.lapses).toBe(1);
    expect(after.fsrsCard.due).toEqual(inMinutes(10));
  });
});

describe('forgetCard', () => {
  test('resets a studied card to new, due now, so it is scheduled as new again', () => {
    const studied = { wordId: 4, fsrsCard: graduated(30) };
    const forgotten = forgetCard(studied, NOW);

    expect(forgotten.wordId).toBe(4);
    expect(forgotten.fsrsCard.state).toBe(State.New);
    expect(forgotten.fsrsCard.due).toEqual(NOW);
    expect(getReviewBucket(forgotten.fsrsCard, false, false)).toBe('new');
    expect(forgotten).not.toHaveProperty('log');
    expect(studied.fsrsCard.state).toBe(State.Review);
  });
});

describe('isDue', () => {
  // NOW is 15:00, so today's study day runs until 04:00 tomorrow, 13 hours away.
  test('a card due at any time before the next 04:00 is due all day today', () => {
    expect(isDue(dueIn(-1))).toBe(true);
    expect(isDue(dueIn(0))).toBe(true);
    expect(isDue(dueIn(6 * HOUR))).toBe(true);
    expect(isDue(dueIn(13 * HOUR - 1))).toBe(true);
  });

  test('a card due from the next 04:00 on waits for that day', () => {
    expect(isDue(dueIn(13 * HOUR))).toBe(false);
    expect(isDue(dueIn(DAY))).toBe(false);
  });

  test('between midnight and 04:00 it is still the previous study day', () => {
    freezeTime('2026-11-27T01:00:00-05:00');
    expect(isDue(fsrsCard(State.Review, new Date('2026-11-27T03:59:00-05:00')))).toBe(true);
    expect(isDue(fsrsCard(State.Review, new Date('2026-11-27T04:00:00-05:00')))).toBe(false);
  });

  test('a learning card due today is due, and an unseen card is never due', () => {
    expect(isDue(learning(-1))).toBe(true);
    expect(isDue(learning(10))).toBe(true);
    expect(isDue(createEmptyCard(new Date(NOW.getTime() - DAY)))).toBe(false);
  });

  test('a due date stored as a string is compared as a date', () => {
    expect(isDue(withStringDue(dueIn(0), new Date(NOW.getTime() - DAY)))).toBe(true);
    expect(isDue(withStringDue(dueIn(0), new Date(NOW.getTime() + DAY)))).toBe(false);
  });
});
