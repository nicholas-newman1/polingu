import { onDocumentWritten } from 'firebase-functions/firestore';
import { db } from '../../shared/firebase.js';
import { openaiApiKey } from '../../shared/secrets.js';
import { addAspectPairOnWrite } from '../../shared/aspectPairOnWrite.js';

/** Built-in words are written only by admins, so this needs no allowance. */
export const onVocabularyAspectPair = onDocumentWritten(
  { document: 'vocabulary/{wordId}', secrets: [openaiApiKey] },
  async (event) => {
    const { wordId } = event.params;
    const ref = db.collection('vocabulary').doc(wordId);
    await addAspectPairOnWrite(event.data?.before?.data(), event.data?.after?.data(), {
      ref,
      duplicatesIn: [db.collection('vocabulary')],
      describe: `vocabulary/${wordId}`,
    });
  }
);
