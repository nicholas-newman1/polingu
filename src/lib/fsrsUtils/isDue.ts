import type { Card as FSRSCard } from 'ts-fsrs';
import { startOfNextStudyDay } from '../studyDay';

/**
 * Whether a studied card is due today: its due date falls before the next study
 * day starts (see studyDay.ts). FSRS keeps the time of day it was reviewed at, so
 * comparing with the exact instant would hold the day's cards back until that hour.
 */
export default function isDue(fsrsCard: FSRSCard, now: Date = new Date()): boolean {
  if (fsrsCard.state === 0) return false;
  return new Date(fsrsCard.due) < startOfNextStudyDay(now);
}
