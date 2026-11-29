import { onDocumentWritten } from 'firebase-functions/firestore';
import { db } from '../../shared/firebase.js';
import { isAdmin } from '../../shared/auth.js';
import { isKilled } from '../../shared/killSwitch.js';
import { reserveAiAssessment } from '../../shared/rateLimits.js';
import { openaiApiKey } from '../../shared/secrets.js';
import { customMirrorSentenceIdFor } from '../../shared/vocabMirror.js';
import { syncMirrorSentences } from '../../shared/vocabMirrorSync.js';

/** Longest example Polish a learner's word may send to the model for a level. */
export const MAX_ASSESSED_EXAMPLE_CHARS = 500;

/**
 * Any signed-in learner can write their own vocabulary, so their examples are levelled
 * only while the AI kill switch is off, only when sentence-sized, and only within a daily
 * allowance. Admins are not limited.
 */
function learnerAssessmentGate(userId: string) {
  let admin: Promise<boolean> | undefined;
  return async (polish: string): Promise<boolean> => {
    admin ??= isAdmin(userId);
    if (await admin) return true;

    if (polish.length > MAX_ASSESSED_EXAMPLE_CHARS) {
      console.warn(`Not levelling a ${polish.length}-character example for user ${userId}`);
      return false;
    }
    if (await isKilled('ai')) return false;
    if (!(await reserveAiAssessment(userId))) {
      console.warn(`User ${userId} has used today's example levelling allowance`);
      return false;
    }
    return true;
  };
}

export const onCustomVocabularyExamplesWrite = onDocumentWritten(
  { document: 'users/{userId}/customVocabulary/{wordId}', secrets: [openaiApiKey] },
  async (event) => {
    const { userId, wordId } = event.params;
    await syncMirrorSentences(event.data?.before?.data(), event.data?.after?.data(), {
      wordId,
      sentences: db.collection('users').doc(userId).collection('customSentences'),
      mirrorIdFor: customMirrorSentenceIdFor,
      describe: (sentenceId) =>
        `custom mirror sentence users/${userId}/customSentences/${sentenceId}`,
      logPrefix: `onCustomVocabularyExamplesWrite: CEFR assessment failed for users/${userId}/customVocabulary/${wordId}`,
      createFields: () => ({ isCustom: true, createdAt: Date.now() }),
      allowAssessment: learnerAssessmentGate(userId),
    });
  }
);
