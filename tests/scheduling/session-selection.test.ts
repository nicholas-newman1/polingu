/**
 * Behaviour every module's scheduler shares: which cards make today's session,
 * the daily new-card allowance, review order, review early and extra new cards.
 * Module-specific behaviour (filters, shuffling) lives in the per-module files.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import {
  MODULES,
  customFirst,
  freezeTime,
  graduated,
  inMinutes,
  learning,
  relearning,
  State,
  type Item,
} from './fixtures';
import { fsrsCard, inDays } from '../helpers/fsrs';

beforeEach(() => freezeTime());

const sorted = (ids: string[]) => [...ids].sort();

describe.each(MODULES)('$name scheduler', (module) => {
  test('sorts each card into new, review or neither by its state and what happened today', () => {
    const items: Item[] = [
      { id: 'never-seen' },
      { id: 'learning-step-due-later', card: learning(10) },
      { id: 'relearning-after-lapse', card: relearning(10) },
      { id: 'overdue', card: graduated(-3) },
      { id: 'due-this-instant', card: fsrsCard(State.Review, new Date()) },
      // Rated Again earlier today and the app was closed: it must come back.
      { id: 'again-before-reload', card: learning(1), introducedToday: true },
      // NOW is 15:00, and the study day runs until 04:00 tomorrow.
      { id: 'due-this-evening', card: fsrsCard(State.Review, inMinutes(6 * 60)) },
      { id: 'due-at-3am', card: fsrsCard(State.Review, inMinutes(12 * 60)) },
      { id: 'due-at-4am', card: fsrsCard(State.Review, inMinutes(13 * 60)) },
      { id: 'not-due-for-days', card: graduated(4) },
      { id: 'learning-finished-today', card: learning(10), reviewedToday: true },
      { id: 'overdue-but-reviewed-on-other-device', card: graduated(-1), reviewedToday: true },
      { id: 'unseen-but-counted-today', introducedToday: true },
    ];

    const session = module.session(items, 20);

    expect(session.new).toEqual(['never-seen']);
    expect(sorted(session.review)).toEqual(
      sorted([
        'learning-step-due-later',
        'relearning-after-lapse',
        'overdue',
        'due-this-instant',
        'again-before-reload',
        'due-this-evening',
        'due-at-3am',
      ])
    );
  });

  test.each([
    // [daily limit, new cards already introduced today, new cards offered now]
    [5, 0, 5],
    [5, 3, 2],
    [5, 5, 0],
    // The limit was lowered after the learner had already studied more.
    [5, 8, 0],
    [0, 0, 0],
  ])(
    'with a limit of %i and %i introduced today, offers %i new cards and keeps every due review',
    (limit, introduced, expected) => {
      const items: Item[] = [
        ...Array.from({ length: 4 }, (_, i) => ({ id: `due-${i}`, card: graduated(-1) })),
        ...Array.from({ length: introduced }, (_, i) => ({
          id: `introduced-${i}`,
          card: learning(10),
          introducedToday: true,
          reviewedToday: true,
        })),
        ...Array.from({ length: 12 }, (_, i) => ({ id: `unseen-${i}` })),
      ];

      const session = module.session(items, limit);

      expect(sorted(session.review)).toEqual(['due-0', 'due-1', 'due-2', 'due-3']);
      expect(session.new).toHaveLength(expected);
      expect(session.new.every((id) => id.startsWith('unseen-'))).toBe(true);
      expect(new Set(session.new).size).toBe(expected);
    }
  );

  test('an empty deck gives an empty session and nothing extra', () => {
    expect(module.session([], 10)).toEqual({ review: [], new: [] });
    expect(module.practiceAhead([], 10)).toEqual([]);
    expect(module.extraNew([], 10)).toEqual([]);
  });

  test('a deck with nothing due and nothing new gives an empty session', () => {
    const items: Item[] = [
      { id: 'a', card: graduated(3) },
      { id: 'b', card: learning(10), reviewedToday: true },
    ];
    expect(module.session(items, 10)).toEqual({ review: [], new: [] });
  });

  test('extra new cards skip cards already introduced today and stop at the requested count', () => {
    const items: Item[] = [
      { id: 'studied', card: graduated(2) },
      { id: 'counted-today', introducedToday: true },
      { id: 'learning', card: learning(10), introducedToday: true },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `unseen-${i}` })),
    ];

    const extra = module.extraNew(items, 4);

    expect(extra).toHaveLength(4);
    expect(new Set(extra).size).toBe(4);
    expect(extra.every((id) => id.startsWith('unseen-'))).toBe(true);
    expect(module.extraNew(items, 50)).toHaveLength(6);
  });

  test('review early stops at the requested count, soonest-due first', () => {
    const items: Item[] = [
      { id: 'in-9-days', card: graduated(9) },
      { id: 'in-2-days', card: graduated(2) },
      { id: 'in-5-days', card: graduated(5) },
      { id: 'in-1-day', card: graduated(1) },
    ];
    expect(module.practiceAhead(items, 3)).toEqual(['in-1-day', 'in-2-days', 'in-5-days']);
  });

  test('review early leaves out unseen, learning and relearning cards and those reviewed today', () => {
    const items: Item[] = [
      { id: 'unseen' },
      { id: 'learning', card: learning(10) },
      { id: 'relearning', card: relearning(10) },
      { id: 'reviewed-today', card: graduated(3), reviewedToday: true },
      { id: 'eligible', card: graduated(3) },
    ];
    expect(module.practiceAhead(items, 10)).toEqual(['eligible']);
  });
});

describe.each(MODULES)('$name review early', (module) => {
  test('does not offer a card that is already due, which belongs in the normal session', () => {
    const items: Item[] = [
      { id: 'overdue', card: graduated(-2) },
      { id: 'due-now', card: fsrsCard(State.Review, new Date()) },
      { id: 'tomorrow', card: graduated(1) },
    ];
    expect(module.practiceAhead(items, 10)).toEqual(['tomorrow']);
  });
});

/** A graduated card due today, `hours` from now (negative for earlier today; NOW is 15:00). */
const dueToday = (hours: number) => graduated(hours / 24);

describe.each(MODULES)('$name review order', (module) => {
  test('with nothing left over from an earlier day, reviews are ordered by due date', () => {
    const items: Item[] = [
      { id: 'due-in-2-hours', card: dueToday(2) },
      { id: 'due-3-hours-ago', card: dueToday(-3) },
      // Introduced yesterday: its 10-minute step has passed, which is not falling behind.
      { id: 'learning-since-yesterday', card: learning(-20 * 60) },
      { id: 'due-9-hours-ago', card: dueToday(-9) },
    ];
    expect(module.session(items, 10).review).toEqual([
      'learning-since-yesterday',
      'due-9-hours-ago',
      'due-3-hours-ago',
      'due-in-2-hours',
    ]);
  });

  test('when behind, the likeliest remembered come first, whoever made them', () => {
    /** A graduated card with the given stability, last reviewed `days` ago and overdue since. */
    const reviewed = (days: number, stability: number) =>
      fsrsCard(State.Review, inDays(-1), { stability, last_review: inDays(-days) });
    const items: Item[] = [
      { id: 'custom-long-overdue', custom: true, card: reviewed(60, 5) },
      { id: 'well-known', card: reviewed(90, 100) },
      { id: 'custom-just-overdue', custom: true, card: reviewed(12, 10) },
      { id: 'overdue', card: reviewed(30, 10) },
    ];
    expect(module.session(items, 10).review).toEqual([
      'well-known',
      'custom-just-overdue',
      'overdue',
      'custom-long-overdue',
    ]);
  });

  test('a review becomes left over at 04:00, not at midnight', () => {
    const evening = new Date('2026-11-26T20:00:00-05:00');
    const items: Item[] = [
      {
        id: 'due-first',
        card: fsrsCard(State.Review, evening, { stability: 5, last_review: inDays(-60) }),
      },
      {
        id: 'better-known',
        card: fsrsCard(State.Review, new Date(evening.getTime() + 60_000), {
          stability: 100,
          last_review: inDays(-60),
        }),
      },
    ];

    freezeTime('2026-11-27T03:59:00-05:00');
    expect(module.session(items, 10).review).toEqual(['due-first', 'better-known']);
    freezeTime('2026-11-27T04:00:00-05:00');
    expect(module.session(items, 10).review).toEqual(['better-known', 'due-first']);
  });

  test('once the left-over reviews are done, the usual order is back', () => {
    const items: Item[] = [
      { id: 'left-over', card: graduated(-3), reviewedToday: true },
      { id: 'due-1-hour-ago', card: dueToday(-1) },
      { id: 'due-9-hours-ago', card: dueToday(-9) },
    ];
    expect(module.session(items, 10).review).toEqual(['due-9-hours-ago', 'due-1-hour-ago']);
  });

  test('when behind, cards missed earlier today wait until after the backlog', () => {
    const missedToday = (minutesAgo: number) =>
      fsrsCard(State.Relearning, inMinutes(10 - minutesAgo), {
        last_review: inMinutes(-minutesAgo),
      });
    const items: Item[] = [
      { id: 'missed-5-min-ago', card: missedToday(5) },
      { id: 'missed-an-hour-ago', card: missedToday(60) },
      { id: 'overdue-6-days', card: graduated(-6) },
      { id: 'overdue-1-day', card: graduated(-1) },
    ];
    expect(module.session(items, 10).review).toEqual([
      'overdue-1-day',
      'overdue-6-days',
      'missed-an-hour-ago',
      'missed-5-min-ago',
    ]);
  });
});

describe.each(MODULES.filter((m) => m.hasCustomCards))('$name custom cards', (module) => {
  test('custom reviews come before built-in ones, each group ordered by due date', () => {
    const items: Item[] = [
      { id: 'system-due-9-hours-ago', card: dueToday(-9) },
      { id: 'custom-due-1-hour-ago', custom: true, card: dueToday(-1) },
      { id: 'system-learning', card: learning(10) },
      { id: 'custom-due-4-hours-ago', custom: true, card: dueToday(-4) },
      { id: 'system-due-2-hours-ago', card: dueToday(-2) },
    ];
    expect(module.session(items, 10).review).toEqual([
      'custom-due-4-hours-ago',
      'custom-due-1-hour-ago',
      'system-due-9-hours-ago',
      'system-due-2-hours-ago',
      'system-learning',
    ]);
  });

  test('custom new cards are introduced before built-in ones', () => {
    const items: Item[] = [
      { id: 'system-1' },
      { id: 'custom-1', custom: true },
      { id: 'system-2' },
      { id: 'custom-2', custom: true },
    ];
    const session = module.session(items, 10);
    expect(sorted(session.new)).toEqual(['custom-1', 'custom-2', 'system-1', 'system-2']);
    expect(customFirst(session.new, items)).toBe(true);
  });

  test('when the allowance is tight, custom cards win the places whatever order the deck is in', () => {
    const items: Item[] = [
      { id: 'system-1' },
      { id: 'custom-1', custom: true },
      { id: 'system-2' },
      { id: 'custom-2', custom: true },
      { id: 'system-3' },
    ];
    const session = module.session(items, 3);
    expect(session.new).toHaveLength(3);
    expect(session.new.slice(0, 2).sort()).toEqual(['custom-1', 'custom-2']);
  });

  test('extra new cards put custom cards first whatever order the deck is in', () => {
    const items: Item[] = [
      { id: 'system-1' },
      { id: 'custom-1', custom: true },
      { id: 'system-2' },
      { id: 'custom-2', custom: true },
    ];
    const extra = module.extraNew(items, 3);
    expect(extra).toHaveLength(3);
    expect(extra.slice(0, 2).sort()).toEqual(['custom-1', 'custom-2']);
  });
});

describe.each(MODULES.filter((m) => m.hasCustomCards))(
  '$name extra new cards with custom cards',
  (module) => {
    test('list custom cards before built-in ones whatever order the deck is in', () => {
      const items: Item[] = [
        { id: 'system-1' },
        { id: 'custom-1', custom: true },
        { id: 'system-2' },
        { id: 'custom-2', custom: true },
      ];
      const extra = module.extraNew(items, 10);
      expect(sorted(extra)).toEqual(['custom-1', 'custom-2', 'system-1', 'system-2']);
      expect(customFirst(extra, items)).toBe(true);
    });
  }
);

describe.each(MODULES)('$name scheduler and the learner’s data', (module) => {
  test('building a session, review early and extra new cards never write to the store or deck', () => {
    // The adapters freeze the store and deck they pass in, so any write throws.
    const items: Item[] = [
      { id: 'unseen-1' },
      { id: 'unseen-2' },
      { id: 'counted-today', introducedToday: true },
      { id: 'overdue', card: graduated(-2) },
      { id: 'learning', card: learning(10), introducedToday: true },
      { id: 'later', card: graduated(3) },
      { id: 'done-today', card: graduated(-1), reviewedToday: true },
    ];
    expect(() => module.session(items, 1)).not.toThrow();
    expect(() => module.practiceAhead(items, 5)).not.toThrow();
    expect(() => module.extraNew(items, 5)).not.toThrow();
    expect(module.session(items, 1).review).toHaveLength(2);
  });
});

describe.each(MODULES.filter((m) => m.hasCustomCards))(
  '$name review early with custom cards',
  (module) => {
    test('offers custom cards before built-in ones, each group soonest-due first', () => {
      const items: Item[] = [
        { id: 'system-in-1-day', card: graduated(1) },
        { id: 'custom-in-8-days', custom: true, card: graduated(8) },
        { id: 'system-in-3-days', card: graduated(3) },
        { id: 'custom-in-2-days', custom: true, card: graduated(2) },
      ];
      expect(module.practiceAhead(items, 3)).toEqual([
        'custom-in-2-days',
        'custom-in-8-days',
        'system-in-1-day',
      ]);
    });
  }
);
