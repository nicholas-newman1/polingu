import { onCall, HttpsError } from 'firebase-functions/https';
import { openaiApiKey } from '../shared/secrets.js';
import {
  findAspectPair,
  holdsTwoForms,
  looksLikeInfinitive,
  MAX_ASPECT_PAIR_ENGLISH_LENGTH,
  MAX_ASPECT_PAIR_INPUT_LENGTH,
  type AspectPairAnswer,
} from '../shared/aspectPair.js';

interface SuggestAspectPairRequest {
  polish: string;
  english?: string;
}

/**
 * Admin only: the aspect pair and ja / ty forms for a word being added, so the Add dialog
 * can fill in the pair and the card's hint.
 */
export const suggestAspectPair = onCall<SuggestAspectPairRequest, Promise<AspectPairAnswer>>(
  { secrets: [openaiApiKey] },
  async (request) => {
    if (!request.auth?.token.admin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { polish, english = '' } = request.data ?? ({} as SuggestAspectPairRequest);
    if (typeof polish !== 'string' || !polish.trim()) {
      throw new HttpsError('invalid-argument', 'Polish word is required.');
    }
    if (typeof english !== 'string') {
      throw new HttpsError('invalid-argument', 'English must be text.');
    }
    if (
      polish.length > MAX_ASPECT_PAIR_INPUT_LENGTH ||
      english.length > MAX_ASPECT_PAIR_ENGLISH_LENGTH
    ) {
      throw new HttpsError('invalid-argument', 'TEXT_TOO_LONG');
    }
    if (holdsTwoForms(polish) || !looksLikeInfinitive(polish)) {
      return { isVerb: false, pair: null, forms: {} };
    }

    return findAspectPair(polish, english.trim());
  }
);
