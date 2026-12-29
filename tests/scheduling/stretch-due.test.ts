import { expect, test } from 'vitest';
import { stretchDue, type StoredFsrsCard } from '../../scripts/lib/stretchDue';
import { State } from './fixtures';

const stored = (overrides: Partial<StoredFsrsCard> = {}): StoredFsrsCard => ({
  state: State.Review,
  last_review: '2026-12-01T20:30:00.000Z',
  due: '2026-12-11T20:30:00.000Z',
  stability: 10,
  difficulty: 5,
  scheduled_days: 10,
  ...overrides,
});

test('a lower target moves a card later, counted from its last review', () => {
  const to = stretchDue(stored(), 0.85)!;

  expect(to.scheduled_days).toBeGreaterThan(10);
  const lastReview = Date.parse(stored().last_review!);
  expect(Date.parse(to.due) - lastReview).toBe(to.scheduled_days * 864e5);
});

test('running it again changes nothing more', () => {
  const once = { ...stored(), ...stretchDue(stored(), 0.85) };
  expect(stretchDue(once, 0.85)).toBeNull();
});

test('a card already due later than the target asks for is never brought forward', () => {
  expect(stretchDue(stored({ due: '2027-03-01T20:30:00.000Z' }), 0.85)).toBeNull();
  expect(stretchDue(stored(), 0.95)).toBeNull();
});

test.each([
  ['new', State.New],
  ['learning', State.Learning],
  ['relearning', State.Relearning],
])('a %s card keeps its due date, which does not come from the target', (_, state) => {
  expect(stretchDue(stored({ state }), 0.85)).toBeNull();
});
