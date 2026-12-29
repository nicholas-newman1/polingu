import { fsrs, type FSRS } from 'ts-fsrs';

const f = fsrs();

export default f;

const byTargetRecall = new Map<number, FSRS>();

/**
 * The scheduler that brings a card back when the learner has a `targetRecall` chance
 * (0-1) of still knowing it, or the default one (90%) without a target.
 */
export function schedulerFor(targetRecall?: number): FSRS {
  if (targetRecall === undefined) return f;
  let scheduler = byTargetRecall.get(targetRecall);
  if (!scheduler) {
    scheduler = fsrs({ request_retention: targetRecall });
    byTargetRecall.set(targetRecall, scheduler);
  }
  return scheduler;
}
