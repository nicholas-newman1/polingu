import type { Card as FSRSCard } from 'ts-fsrs';

export type TranslationDirection = 'en-to-pl' | 'pl-to-en';

/** When each id was last added to or removed from a day's session list, keyed `${list}:${id}`. */
export type SessionChanges = Record<string, number>;

/** An id in a day's session lists: a card id, word id, verb id or conjugation form key. */
export type SessionId = string | number;

/** What every deck keeps per card; each deck adds the card's own id field. */
export interface CardReviewData {
  fsrsCard: FSRSCard;
}

/** The settings every deck has for each part it is studied in; a deck may add its own. */
export interface ReviewSettings {
  newCardsPerDay: number;
  /**
   * The share of cards the learner should still know when they come due (0.85 is 85%); lower
   * means longer intervals and fewer reviews. Unset uses FSRS's own 90%. Not offered in the
   * app: scripts/set-target-recall.ts sets it and moves the due dates to match.
   */
  targetRecall?: number;
}

/** A deck's review progress: every card studied, plus today's session lists. */
export interface ReviewDataStore<R extends CardReviewData, Id extends SessionId = string> {
  cards: Record<string, R>;
  reviewedToday: Id[];
  newCardsToday: Id[];
  lastReviewDate: string;
  /** When each id was added to or removed from the lists above; see sessionLists.ts. */
  changedAt?: SessionChanges;
}
