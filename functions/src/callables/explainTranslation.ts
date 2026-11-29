import { createHash } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/https';
import { db } from '../shared/firebase.js';
import { openaiApiKey } from '../shared/secrets.js';
import { CHAT_MODEL_PARAMS, createConfiguredOpenAI } from '../shared/openai.js';
import { requestJsonCompletion } from '../shared/openaiJson.js';
import { assertNotKilled } from '../shared/killSwitch.js';
import {
  getNextMidnightUTC,
  MAX_EXPLANATIONS_PER_DAY,
  readDailyAllowance,
} from '../shared/rateLimits.js';
import {
  EXPLANATION_SCHEMA,
  EXPLANATION_SYSTEM_PROMPT,
  EXPLANATION_VERSION,
  explainWords,
  MAX_EXPLAIN_CONTEXT_LENGTH,
  MAX_EXPLAIN_TEXT_LENGTH,
  MAX_EXPLAIN_WORDS,
  normalizeExplainContext,
  normalizeExplainText,
  toExplanation,
  type Explanation,
} from '../shared/explanation.js';

interface ExplainRequest {
  text: string;
  context?: string;
}

interface ExplainResponse {
  explanation: Explanation;
}

/**
 * Explanations already written, shared by every learner. Keyed by a hash of the text and
 * its sentence, so the sentence (which may come from a learner's own book) isn't stored,
 * nor who asked.
 */
const CACHE_COLLECTION = 'translationExplanations';

function validateRequest(data: ExplainRequest | undefined) {
  const { text, context } = data ?? ({} as ExplainRequest);
  if (typeof text !== 'string' || !normalizeExplainText(text)) {
    throw new HttpsError('invalid-argument', 'Text is required.');
  }
  if (text.length > MAX_EXPLAIN_TEXT_LENGTH || explainWords(text).length > MAX_EXPLAIN_WORDS) {
    throw new HttpsError('invalid-argument', 'TEXT_TOO_LONG');
  }
  if (context !== undefined && context !== null && typeof context !== 'string') {
    throw new HttpsError('invalid-argument', 'Context must be text.');
  }
  if (context && context.length > MAX_EXPLAIN_CONTEXT_LENGTH) {
    throw new HttpsError('invalid-argument', 'Context too long.');
  }
}

function cacheId(text: string, context: string): string {
  return createHash('sha256')
    .update(JSON.stringify([EXPLANATION_VERSION, text, context]))
    .digest('hex');
}

async function readCached(
  ref: FirebaseFirestore.DocumentReference
): Promise<Explanation | undefined> {
  const data = (await ref.get()).data();
  if (!data || data.version !== EXPLANATION_VERSION) return undefined;
  try {
    return toExplanation(data.explanation);
  } catch {
    return undefined;
  }
}

/** Spends one of the learner's explanations for today, or refuses once they are used up. */
async function reserveExplanation(userId: string, resetTime: string): Promise<void> {
  const allowed = await db.runTransaction(async (tx) => {
    const allowance = await readDailyAllowance(
      tx,
      userId,
      'explanations',
      MAX_EXPLANATIONS_PER_DAY
    );
    if (allowance.exhausted) return false;
    allowance.spend();
    return true;
  });
  if (!allowed) throw new HttpsError('resource-exhausted', `EXPLAIN_LIMIT_DAILY:${resetTime}`);
}

async function writeExplanation(text: string, context: string): Promise<Explanation> {
  const openai = await createConfiguredOpenAI();
  let explanation: Explanation | undefined;
  await requestJsonCompletion<unknown>(
    openai,
    {
      ...CHAT_MODEL_PARAMS,
      messages: [
        { role: 'system', content: EXPLANATION_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify({ text, context }) },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'explanation', strict: true, schema: EXPLANATION_SCHEMA },
      },
      temperature: 0.2,
      max_completion_tokens: 900,
    },
    (parsed) => {
      explanation = toExplanation(parsed);
    }
  );
  return explanation!;
}

export const explainTranslation = onCall<ExplainRequest, Promise<ExplainResponse>>(
  { secrets: [openaiApiKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in to see explanations.');
    }

    validateRequest(request.data);
    const text = normalizeExplainText(request.data.text);
    const context = normalizeExplainContext(request.data.context);
    const ref = db.collection(CACHE_COLLECTION).doc(cacheId(text, context));

    const cached = await readCached(ref);
    if (cached) return { explanation: cached };

    const isAdmin = !!request.auth.token?.admin;
    if (!isAdmin) {
      await assertNotKilled('ai');
      await reserveExplanation(request.auth.uid, getNextMidnightUTC());
    }

    const explanation = await writeExplanation(text, context);

    try {
      await ref.create({ explanation, version: EXPLANATION_VERSION, createdAt: Date.now() });
    } catch (error) {
      // Another request for the same text wrote it first; either answer will do.
      if ((error as { code?: number }).code !== 6) {
        console.error('Failed to cache explanation:', error);
      }
    }

    return { explanation };
  }
);
