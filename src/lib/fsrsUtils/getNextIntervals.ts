import { Rating, type Card as FSRSCard, type Grade } from 'ts-fsrs';
import { schedulerFor } from './fsrsInstance';
import formatInterval from './formatInterval';

export default function getNextIntervals(
  fsrsCard: FSRSCard,
  now: Date = new Date(),
  targetRecall?: number
): Record<Grade, string> {
  const result = schedulerFor(targetRecall).repeat(fsrsCard, now);

  return {
    [Rating.Again]: formatInterval(result[Rating.Again].card, now),
    [Rating.Hard]: formatInterval(result[Rating.Hard].card, now),
    [Rating.Good]: formatInterval(result[Rating.Good].card, now),
    [Rating.Easy]: formatInterval(result[Rating.Easy].card, now),
  };
}
