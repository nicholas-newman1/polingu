import { studyDayString } from '../studyDay';

/**
 * Today's study day as YYYY-MM-DD. Daily review counters roll over at 04:00 on
 * the learner's own clock, not at UTC midnight (see studyDay.ts).
 */
export function getTodayString(): string {
  return studyDayString();
}
