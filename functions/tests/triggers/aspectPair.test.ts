/**
 * Verb cards hold both aspects ("robić / zrobić"), with the ja / ty forms of each as the
 * first line of their notes ("robię, robisz / zrobię, zrobisz"). The Add dialog asks
 * suggestAspectPair for the partner and forms, and the vocabulary triggers fill them in for
 * cards added any other way. Both are admin-only for now, since they can call the model.
 */
import { describe, expect, test, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/https';
import { suggestAspectPair } from '../../src/callables/suggestAspectPair.js';
import { onVocabularyAspectPair } from '../../src/triggers/firestore/onVocabularyAspectPair.js';
import { onCustomVocabularyAspectPair } from '../../src/triggers/firestore/onCustomVocabularyAspectPair.js';
import {
  combineAspectPair,
  conjugationHint,
  looksLikeInfinitive,
  polishForms,
  toAspectPairAnswer,
} from '../../src/shared/aspectPair.js';
import { createUser, db, installFakes, openai } from '../support/sdk.js';
import { call, runDocumentWrite } from '../support/invoke.js';

vi.mock('firebase-admin/app', () => import('../support/sdk.js').then((m) => m.adminApp));
vi.mock('firebase-admin/firestore', () =>
  import('../support/sdk.js').then((m) => m.adminFirestore)
);
vi.mock('firebase-admin/storage', () => import('../support/sdk.js').then((m) => m.adminStorage));
vi.mock('firebase-admin/auth', () => import('../support/sdk.js').then((m) => m.adminAuth));
vi.mock('openai', () => import('../support/sdk.js').then((m) => m.openaiModule));

installFakes();

const admin = createUser('admin-1', { admin: true });
const learner = createUser('learner-1');

type Conjugation = { infinitive: string; ja: string; ty: string };

const reply = (
  isVerb: boolean,
  imperfective: string | null,
  perfective: string | null,
  conjugations: Conjugation[] = []
) => JSON.stringify({ isVerb, imperfective, perfective, conjugations });

const czekać = { infinitive: 'czekać', ja: 'czekam', ty: 'czekasz' };
const poczekać = { infinitive: 'poczekać', ja: 'poczekam', ty: 'poczekasz' };

/** A conjugation-deck verb with its ja / ty forms in the tense its card hint uses. */
const verbDoc = (
  infinitive: string,
  aspect: 'Imperfective' | 'Perfective',
  aspectPair: string,
  [ja, ty]: [string, string]
) => ({
  infinitive,
  aspect,
  aspectPair,
  conjugations: {
    [aspect === 'Perfective' ? 'future' : 'present']: { '1sg': { pl: ja }, '2sg': { pl: ty } },
  },
});

describe('aspect pair helpers', () => {
  test('recognises single infinitives, reflexive or not', () => {
    expect(looksLikeInfinitive('robić')).toBe(true);
    expect(looksLikeInfinitive(' Cieszyć  się ')).toBe(true);
    expect(looksLikeInfinitive('móc')).toBe(true);
    expect(looksLikeInfinitive('robię')).toBe(false);
    expect(looksLikeInfinitive('muszę zrobić kupę')).toBe(false);
    expect(looksLikeInfinitive('robić / zrobić')).toBe(false);
  });

  test('puts the imperfective first and splits a card back into its forms', () => {
    expect(combineAspectPair('Robić', 'zrobić').combined).toBe('robić / zrobić');
    expect(polishForms('robić / zrobić')).toEqual(['robić', 'zrobić']);
    expect(polishForms('kot')).toEqual(['kot']);
  });

  test('accepts a model answer only when one side is the word asked about', () => {
    expect(
      toAspectPairAnswer({ isVerb: true, imperfective: 'robić', perfective: 'zrobić' }, 'zrobić')
    ).toEqual({ isVerb: true, pair: combineAspectPair('robić', 'zrobić'), forms: {} });
    expect(
      toAspectPairAnswer({ isVerb: true, imperfective: 'czynić', perfective: 'uczynić' }, 'robić')
    ).toEqual({ isVerb: true, pair: null, forms: {} });
    expect(
      toAspectPairAnswer({ isVerb: true, imperfective: 'być', perfective: null }, 'być')
    ).toEqual({ isVerb: true, pair: null, forms: {} });
    expect(() => toAspectPairAnswer({ pair: 'x' }, 'robić')).toThrow();
  });

  test('keeps only forms that belong to the card and look like conjugated verbs', () => {
    const answer = toAspectPairAnswer(
      {
        isVerb: true,
        imperfective: 'uczyć się',
        perfective: 'nauczyć się',
        conjugations: [
          { infinitive: 'Uczyć się', ja: 'uczę się', ty: 'uczysz się' },
          // Missing "się", so it is dropped.
          { infinitive: 'nauczyć się', ja: 'nauczę', ty: 'nauczysz' },
          { infinitive: 'czytać', ja: 'czytam', ty: 'czytasz' },
          { infinitive: 'uczyć się', ja: 'ja uczę się, ty', ty: '' },
        ],
      },
      'uczyć się'
    );
    expect(answer.forms).toEqual({ 'uczyć się': 'uczę się, uczysz się' });
    expect(
      toAspectPairAnswer(
        { isVerb: true, imperfective: null, perfective: null, conjugations: [] },
        'musieć'
      ).forms
    ).toEqual({});
  });

  test('builds the hint in the card order, only when every verb has forms', () => {
    const forms = { robić: 'robię, robisz', zrobić: 'zrobię, zrobisz' };
    expect(conjugationHint('robić / zrobić', forms)).toBe('robię, robisz / zrobię, zrobisz');
    expect(conjugationHint('robić', forms)).toBe('robię, robisz');
    expect(conjugationHint('czytać / przeczytać', { czytać: 'czytam, czytasz' })).toBeNull();
  });
});

describe('suggestAspectPair', () => {
  test('takes the pair and forms from the verbs collection without calling the model', async () => {
    db.seed('verbs/zrobic', verbDoc('zrobić', 'Perfective', 'robic', ['zrobię', 'zrobisz']));
    db.seed('verbs/robic', verbDoc('robić', 'Imperfective', 'zrobic', ['robię', 'robisz']));

    await expect(
      call(suggestAspectPair, { polish: 'zrobić', english: 'to do' }, admin)
    ).resolves.toEqual({
      isVerb: true,
      pair: combineAspectPair('robić', 'zrobić'),
      forms: { robić: 'robię, robisz', zrobić: 'zrobię, zrobisz' },
    });
    expect(openai.chatRequests).toHaveLength(0);
  });

  test('asks the model for verbs the collection lacks', async () => {
    openai.replyWith(reply(true, 'czekać', 'poczekać', [czekać, poczekać]));
    const result = await call(suggestAspectPair, { polish: 'czekać', english: 'to wait' }, admin);
    expect(result.pair?.combined).toBe('czekać / poczekać');
    expect(result.forms).toEqual({ czekać: 'czekam, czekasz', poczekać: 'poczekam, poczekasz' });
    expect(openai.chatRequests).toHaveLength(1);
  });

  test('does not call the model for phrases, conjugated forms or cards already paired', async () => {
    for (const polish of ['idziemy na plażę', 'robię', 'robić / zrobić']) {
      await expect(call(suggestAspectPair, { polish }, admin)).resolves.toEqual({
        isVerb: false,
        pair: null,
        forms: {},
      });
    }
    expect(openai.chatRequests).toHaveLength(0);
  });

  test('rejects overlong input', async () => {
    const error = await call(suggestAspectPair, { polish: `${'a'.repeat(60)}ć` }, admin).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(HttpsError);
    expect(openai.chatRequests).toHaveLength(0);
  });
});

const CUSTOM_PATTERN = 'users/{userId}/customVocabulary/{wordId}';
const customPath = (uid: string, id = 'w1') => `users/${uid}/customVocabulary/${id}`;

describe('onCustomVocabularyAspectPair', () => {
  test("adds the partner and the hint to an admin's new verb and marks it checked", async () => {
    openai.replyWith(reply(true, 'czekać', 'poczekać', [czekać, poczekać]));
    await runDocumentWrite(
      onCustomVocabularyAspectPair,
      CUSTOM_PATTERN,
      customPath(admin.uid),
      undefined,
      {
        polish: 'poczekać',
        english: 'to wait',
        notes: 'Often with "na".',
      }
    );
    expect(db.data(customPath(admin.uid))).toMatchObject({
      polish: 'czekać / poczekać',
      partOfSpeech: 'verb',
      aspectPairChecked: true,
      notes: 'czekam, czekasz / poczekam, poczekasz\nOften with "na".',
    });
  });

  test('gives no hint when the model leaves out a verb on the card', async () => {
    openai.replyWith(reply(true, 'czekać', 'poczekać', [czekać]));
    const path = customPath(admin.uid);
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'czekać',
    });
    expect(db.data(path)).toEqual({
      polish: 'czekać / poczekać',
      partOfSpeech: 'verb',
      aspectPairChecked: true,
    });
  });

  test("leaves a learner's word alone without calling the model", async () => {
    const word = { polish: 'czekać', english: 'to wait' };
    await runDocumentWrite(
      onCustomVocabularyAspectPair,
      CUSTOM_PATTERN,
      customPath(learner.uid),
      undefined,
      word
    );
    expect(db.data(customPath(learner.uid))).toEqual(word);
    expect(openai.chatRequests).toHaveLength(0);
  });

  test('skips words already checked, non-verbs and edits that do not make a word a verb', async () => {
    const path = customPath(admin.uid);
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'czekać',
      aspectPairChecked: true,
    });
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'kot',
    });
    await runDocumentWrite(
      onCustomVocabularyAspectPair,
      CUSTOM_PATTERN,
      path,
      { polish: 'czekać', english: 'wait' },
      { polish: 'czekać', english: 'to wait' }
    );
    expect(openai.chatRequests).toHaveLength(0);
  });

  test('does not add the hint twice when the notes already start with it', async () => {
    openai.replyWith(
      reply(true, null, null, [{ infinitive: 'musieć', ja: 'muszę', ty: 'musisz' }])
    );
    const path = customPath(admin.uid);
    await runDocumentWrite(
      onCustomVocabularyAspectPair,
      CUSTOM_PATTERN,
      path,
      { polish: 'musieć', notes: 'muszę, musisz\nModal verb.' },
      { polish: 'musieć', notes: 'muszę, musisz\nModal verb.', partOfSpeech: 'verb' }
    );
    expect(db.data(path)).toEqual({
      polish: 'musieć',
      notes: 'muszę, musisz\nModal verb.',
      partOfSpeech: 'verb',
      aspectPairChecked: true,
    });
  });

  test('looks again when an existing word is marked a verb', async () => {
    openai.replyWith(reply(true, 'czekać', 'poczekać'));
    const path = customPath(admin.uid);
    await runDocumentWrite(
      onCustomVocabularyAspectPair,
      CUSTOM_PATTERN,
      path,
      { polish: 'czekać' },
      { polish: 'czekać', partOfSpeech: 'verb' }
    );
    expect(db.data(path)).toMatchObject({ polish: 'czekać / poczekać', aspectPairChecked: true });
  });

  test('does not pair a word whose partner is already a card, but gives it its own hint', async () => {
    db.seed('vocabulary/7', { id: 7, polish: 'czekać / poczekać', english: 'to wait' });
    openai.replyWith(reply(true, 'czekać', 'poczekać', [czekać, poczekać]));
    const path = customPath(admin.uid);
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'czekać',
    });
    expect(db.data(path)).toEqual({
      polish: 'czekać',
      partOfSpeech: 'verb',
      aspectPairChecked: true,
      notes: 'czekam, czekasz',
    });
  });

  test('gives a verb with no partner its hint without changing its Polish', async () => {
    openai.replyWith(
      reply(true, null, null, [{ infinitive: 'musieć', ja: 'muszę', ty: 'musisz' }])
    );
    const path = customPath(admin.uid);
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'musieć',
    });
    expect(db.data(path)).toEqual({
      polish: 'musieć',
      partOfSpeech: 'verb',
      aspectPairChecked: true,
      notes: 'muszę, musisz',
    });
  });

  test('leaves the word unchecked when the lookup fails', async () => {
    openai.replyWith(new Error('model down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const path = customPath(admin.uid);
    await runDocumentWrite(onCustomVocabularyAspectPair, CUSTOM_PATTERN, path, undefined, {
      polish: 'czekać',
    });
    expect(db.data(path)).toEqual({ polish: 'czekać' });
  });
});

describe('onVocabularyAspectPair', () => {
  test('pairs a new built-in verb', async () => {
    openai.replyWith(reply(true, 'czytać', 'przeczytać'));
    await runDocumentWrite(
      onVocabularyAspectPair,
      'vocabulary/{wordId}',
      'vocabulary/12',
      undefined,
      {
        id: 12,
        polish: 'czytać',
        english: 'to read',
      }
    );
    expect(db.data('vocabulary/12')).toMatchObject({
      polish: 'czytać / przeczytać',
      aspectPairChecked: true,
    });
  });
});
