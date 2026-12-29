import type { Card as FSRSCard, Grade } from 'ts-fsrs';
import { schedulerFor } from './fsrsInstance';

export default function rateCard<T extends { fsrsCard: FSRSCard }>(
  reviewData: T,
  rating: Grade,
  now: Date = new Date(),
  targetRecall?: number
): T {
  const scheduled = schedulerFor(targetRecall).repeat(reviewData.fsrsCard, now);
  return { ...reviewData, fsrsCard: scheduled[rating].card };
}
