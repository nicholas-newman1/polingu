import { onCall, HttpsError } from 'firebase-functions/https';
import { db } from '../shared/firebase.js';
import { deeplApiKey } from '../shared/secrets.js';
import { requestDeepL, requireDeepLKey } from '../shared/deepl.js';
import { assertNotKilled } from '../shared/killSwitch.js';
import {
  cacheKeyAppearsInSource,
  cleanTextForCacheKey,
  getNextMidnightUTC,
  reserveTranslationBudget,
} from '../shared/rateLimits.js';

const MAX_TEXT_LENGTH = 500;

interface TranslateRequest {
  text: string;
  targetLang: 'EN' | 'PL';
  context?: string;
  declensionCardId?: number;
  sentenceId?: string;
  vocabulary?: boolean;
}

interface TranslateResponse {
  translatedText: string;
  charsUsedToday: number;
  resetTime: string;
}

function validateRequest(data: TranslateRequest) {
  const { text, targetLang, context, vocabulary } = data;
  if (!text || typeof text !== 'string') {
    throw new HttpsError('invalid-argument', 'Text is required.');
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new HttpsError('invalid-argument', 'TEXT_TOO_LONG');
  }
  if (targetLang !== 'EN' && targetLang !== 'PL') {
    throw new HttpsError('invalid-argument', 'Target language must be EN or PL.');
  }
  if (context !== undefined && context !== null && typeof context !== 'string') {
    throw new HttpsError('invalid-argument', 'Context must be text.');
  }
  if (context && context.length > 1000) {
    throw new HttpsError('invalid-argument', 'Context too long.');
  }
  if (vocabulary !== undefined && typeof vocabulary !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Vocabulary must be a boolean.');
  }
}

/** Letters, digits and punctuation: everything a tapped word or selected phrase can hold. */
const CACHEABLE_TEXT = /^[a-ząćęłńóśźż0-9\s.,!?;:'"„”“‚‘’«»()…–—-]+$/iu;

const isCardId = (id: unknown): id is number => Number.isSafeInteger(id) && (id as number) >= 0;

const isSentenceId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 200 && !id.includes('/');

/**
 * Caches a word translation on a built-in card, which every learner then shows instead of
 * asking DeepL. Any signed-in learner can call this, so only a plain lookup is cached:
 * text made only of the card's letters and punctuation (nothing the cache key drops), sent
 * with no context or with the card's own text, for a word in the card that has no cached
 * translation yet.
 */
async function cacheTranslationOnDoc(
  docRef: FirebaseFirestore.DocumentReference,
  sourceField: string,
  { text, context }: Pick<TranslateRequest, 'text' | 'context'>,
  translatedText: string
) {
  const cacheKey = cleanTextForCacheKey(text);
  if (!cacheKey || !CACHEABLE_TEXT.test(text)) return;

  const snap = await docRef.get();
  const data = snap.data();
  const source = typeof data?.[sourceField] === 'string' ? (data[sourceField] as string) : '';
  if (context && context.trim() !== source.trim()) return;
  if (data?.translations?.[cacheKey] !== undefined) return;

  if (cacheKeyAppearsInSource(cacheKey, source)) {
    await docRef.update({ [`translations.${cacheKey}`]: translatedText });
  }
}

export const translate = onCall<TranslateRequest, Promise<TranslateResponse>>(
  { secrets: [deeplApiKey] },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in to use the translator.');
    }

    validateRequest(request.data);
    const userId = request.auth.uid;
    const { text, targetLang, context, declensionCardId, sentenceId, vocabulary } = request.data;

    const isAdmin = !!request.auth.token?.admin;
    const resetTime = getNextMidnightUTC();

    if (!isAdmin) {
      await assertNotKilled('translate');
    }

    const { charsUsedAfter } = await reserveTranslationBudget(
      userId,
      text.length,
      isAdmin,
      resetTime
    );

    const apiKey = requireDeepLKey();
    const translatedText = await requestDeepL(apiKey, text, targetLang, { context, vocabulary });

    if (targetLang === 'EN') {
      if (isCardId(declensionCardId)) {
        const cardRef = db.collection('declensionCards').doc(String(declensionCardId));
        await cacheTranslationOnDoc(cardRef, 'back', { text, context }, translatedText);
      }
      if (isSentenceId(sentenceId)) {
        const sentenceRef = db.collection('sentences').doc(sentenceId);
        await cacheTranslationOnDoc(sentenceRef, 'polish', { text, context }, translatedText);
      }
    }

    return {
      translatedText,
      charsUsedToday: charsUsedAfter,
      resetTime,
    };
  }
);
