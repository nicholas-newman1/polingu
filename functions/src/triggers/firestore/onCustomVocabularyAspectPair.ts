import { onDocumentWritten } from 'firebase-functions/firestore';
import { db } from '../../shared/firebase.js';
import { isAdmin } from '../../shared/auth.js';
import { openaiApiKey } from '../../shared/secrets.js';
import { addAspectPairOnWrite, wantsAspectPair } from '../../shared/aspectPairOnWrite.js';

/** Admins only for now: a learner's write must not be able to start a model call. */
export const onCustomVocabularyAspectPair = onDocumentWritten(
  { document: 'users/{userId}/customVocabulary/{wordId}', secrets: [openaiApiKey] },
  async (event) => {
    const { userId, wordId } = event.params;
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!wantsAspectPair(before, after)) return;
    if (!(await isAdmin(userId))) return;

    const user = db.collection('users').doc(userId);
    await addAspectPairOnWrite(before, after, {
      ref: user.collection('customVocabulary').doc(wordId),
      duplicatesIn: [db.collection('vocabulary'), user.collection('customVocabulary')],
      describe: `users/${userId}/customVocabulary/${wordId}`,
    });
  }
);
