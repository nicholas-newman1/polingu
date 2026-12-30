import { HttpsError } from 'firebase-functions/https';
import { db } from './firebase.js';

const MAX_REQUESTS_PER_MINUTE = 120;
const MAX_CHARS_PER_DAY = 1500;

interface RateLimitDoc {
  dailyCharsUsed: number;
  dailyCharsDate: string;
  recentRequests: number[];
}

function getUTCDateString(): string {
  return new Date().toISOString().split('T')[0];
}

export function getNextMidnightUTC(): string {
  const now = new Date();
  const tomorrow = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return tomorrow.toISOString();
}

function filterRecentRequests(recentRequests: number[]): number[] {
  const oneMinuteAgo = Date.now() - 60000;
  return recentRequests.filter((ts) => ts > oneMinuteAgo);
}

export async function reserveTranslationBudget(
  userId: string,
  charCount: number,
  isAdmin: boolean,
  resetTime: string
): Promise<{ charsUsedAfter: number }> {
  const ref = db.collection('userRateLimits').doc(userId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const today = getUTCDateString();
    const data = snap.exists ? (snap.data() as RateLimitDoc | undefined) : undefined;

    const dailyCharsUsed = !data || data.dailyCharsDate !== today ? 0 : data.dailyCharsUsed || 0;
    const recentRequests = filterRecentRequests(data?.recentRequests || []);

    if (!isAdmin) {
      if (recentRequests.length >= MAX_REQUESTS_PER_MINUTE) {
        throw new HttpsError('resource-exhausted', 'RATE_LIMIT_MINUTE');
      }
      if (dailyCharsUsed + charCount > MAX_CHARS_PER_DAY) {
        throw new HttpsError('resource-exhausted', `RATE_LIMIT_DAILY:${resetTime}`);
      }
    }

    const charsUsedAfter = dailyCharsUsed + charCount;
    // Merged, so the daily allowances below that share this doc are kept.
    tx.set(
      ref,
      {
        dailyCharsUsed: charsUsedAfter,
        dailyCharsDate: today,
        recentRequests: [...recentRequests, Date.now()],
      } satisfies RateLimitDoc,
      { merge: true }
    );

    return { charsUsedAfter };
  });
}

/** Paid work a learner may start a limited number of times per UTC day. */
export type DailyAllowance =
  'aiAssessments' | 'audioItems' | 'conversation' | 'conversationRecaps' | 'explanations';

/** CEFR level checks a learner's custom vocabulary examples may use per day. */
export const MAX_AI_ASSESSMENTS_PER_DAY = 100;
/** Word and phrase explanations a learner may have OpenAI write per day; cached ones are free. */
export const MAX_EXPLANATIONS_PER_DAY = 50;
/**
 * Conversation requests a learner may make per day. A turn takes two, one to write down what
 * they said and one for the answer, so this is about five conversations of ten turns.
 */
export const MAX_CONVERSATION_REQUESTS_PER_DAY = 120;
/** Recaps are counted apart, so using up the requests mid-conversation still leaves its recap. */
export const MAX_CONVERSATION_RECAPS_PER_DAY = 10;
/** Audio items (uploads or text-to-audio) a learner may create per day, deleted ones included. */
export const MAX_AUDIO_ITEMS_PER_DAY = 5;

/**
 * Reads a learner's use of `allowance` today inside `tx`. `spend()` records one more use;
 * call it after the transaction's other reads, since Firestore needs every read before
 * any write.
 */
export async function readDailyAllowance(
  tx: FirebaseFirestore.Transaction,
  userId: string,
  allowance: DailyAllowance,
  limit: number
): Promise<{ exhausted: boolean; spend: () => void }> {
  const ref = db.collection('userRateLimits').doc(userId);
  const today = getUTCDateString();
  const data = (await tx.get(ref)).data();
  const used = data?.[`${allowance}Date`] === today ? Number(data[`${allowance}Used`]) || 0 : 0;

  return {
    exhausted: used >= limit,
    spend: () => {
      tx.set(ref, { [`${allowance}Date`]: today, [`${allowance}Used`]: used + 1 }, { merge: true });
    },
  };
}

/** Spends one use of `allowance`; false when today's are used up. */
export function reserveDailyAllowance(
  userId: string,
  allowance: DailyAllowance,
  limit: number
): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const { exhausted, spend } = await readDailyAllowance(tx, userId, allowance, limit);
    if (exhausted) return false;
    spend();
    return true;
  });
}

/** Spends one of the learner's daily CEFR checks; false when today's are used up. */
export function reserveAiAssessment(userId: string): Promise<boolean> {
  return reserveDailyAllowance(userId, 'aiAssessments', MAX_AI_ASSESSMENTS_PER_DAY);
}

export function cleanTextForCacheKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9ąćęłńóśźż ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

export function cacheKeyAppearsInSource(cacheKey: string, sourceText: string): boolean {
  if (!cacheKey || !sourceText) return false;
  const cleanedSource = cleanTextForCacheKey(sourceText);
  if (!cleanedSource) return false;
  return ` ${cleanedSource} `.includes(` ${cacheKey} `);
}
