import { State } from 'ts-fsrs';
import { schedulerFor } from '../../src/lib/fsrsUtils/fsrsInstance.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The scheduling fields of a card as Firestore holds it, with dates as ISO strings. */
export interface StoredFsrsCard {
  state: number;
  due: string;
  last_review?: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
}

/**
 * The due date and interval a graduated card gets from `targetRecall`, counted from its last
 * review, or null if that isn't later than its present due date: a card is never brought
 * forward, so running this can only shrink the backlog.
 */
export function stretchDue(
  card: StoredFsrsCard,
  targetRecall: number
): Pick<StoredFsrsCard, 'due' | 'scheduled_days'> | null {
  if (card.state !== State.Review || !card.last_review) return null;
  const days = schedulerFor(targetRecall).model.nextInterval(card, targetRecall);
  const due = Date.parse(card.last_review) + days * DAY_MS;
  if (!(due > Date.parse(card.due))) return null;
  return { due: new Date(due).toISOString(), scheduled_days: days };
}
