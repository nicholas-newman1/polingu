import type { Card as FSRSCard } from 'ts-fsrs';
import f from './fsrsInstance';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The chance (0-1) that the learner still remembers a studied card, by FSRS's forgetting curve. */
export default function recallChance(fsrsCard: FSRSCard, now: Date = new Date()): number {
  const lastReview = fsrsCard.last_review ? new Date(fsrsCard.last_review) : now;
  const elapsedDays = Math.max(0, (now.getTime() - lastReview.getTime()) / DAY_MS);
  return f.model.forgettingCurve(fsrsCard, elapsedDays);
}
