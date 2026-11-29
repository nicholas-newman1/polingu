import { describe, expect, test, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/https';
import { explainTranslation } from '../../src/callables/explainTranslation.js';
import { toExplanation } from '../../src/shared/explanation.js';
import { MAX_EXPLANATIONS_PER_DAY } from '../../src/shared/rateLimits.js';
import { OPENAI_KEY, createUser, db, installFakes, openai } from '../support/sdk.js';
import { call } from '../support/invoke.js';
import { DAY, installTestClock, utcDate } from '../support/clock.js';

vi.mock('firebase-admin/app', () => import('../support/sdk.js').then((m) => m.adminApp));
vi.mock('firebase-admin/firestore', () =>
  import('../support/sdk.js').then((m) => m.adminFirestore)
);
vi.mock('firebase-admin/storage', () => import('../support/sdk.js').then((m) => m.adminStorage));
vi.mock('openai', () => import('../support/sdk.js').then((m) => m.openaiModule));

installFakes();
installTestClock();

const learner = createUser('learner-1');
const admin = createUser('admin-1', { admin: true });
const LIMIT_DOC = `userRateLimits/${learner.uid}`;
const CACHE = 'translationExplanations';

const KOT = {
  kind: 'lexeme',
  reason: null,
  phrase: null,
  lexeme: {
    lemma: 'kot',
    lemmaTranslation: 'cat',
    partOfSpeech: 'noun',
    formNote: "genitive singular, after 'nie ma'",
    gender: 'masculine',
    genitiveSingular: 'kota',
    aspect: null,
    aspectPartner: null,
    presentForms: null,
    derivedFrom: null,
    contextNuance: 'The animal; nothing figurative here.',
    alternativeReading: null,
    synonyms: [{ word: 'kocur', nuance: 'A tomcat; male and a bit colloquial.' }],
  },
};

const EXPLAINED_KOT = toExplanation(KOT);

const ask = (data: Record<string, unknown>, user = learner) =>
  call(explainTranslation, data as never, user);

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(HttpsError);
  return error as HttpsError;
}

const userMessage = (i = 0) =>
  JSON.parse(openai.chatRequests[i].messages.find((m) => m.role === 'user')!.content);

describe('access and input', () => {
  test('signed-out callers are refused before OpenAI is asked', async () => {
    const error = await rejection(call(explainTranslation, { text: 'kota' } as never));
    expect(error.code).toBe('unauthenticated');
    expect(openai.chatRequests).toHaveLength(0);
  });

  test.each([
    ['no text', {}, 'Text is required.'],
    ['text of punctuation alone', { text: ' … ' }, 'Text is required.'],
    ['text that is not a string', { text: 5 }, 'Text is required.'],
    ['seven words', { text: 'a b c d e f g' }, 'TEXT_TOO_LONG'],
    ['over 100 characters', { text: 'a'.repeat(101) }, 'TEXT_TOO_LONG'],
    [
      'a context that is not text',
      { text: 'kot', context: ['Mam kota.'] },
      'Context must be text.',
    ],
    [
      'a context over 1000 characters',
      { text: 'kot', context: 'x'.repeat(1001) },
      'Context too long.',
    ],
  ])('rejects %s without spending an explanation', async (_case, data, message) => {
    const error = await rejection(ask(data));
    expect(error).toMatchObject({ code: 'invalid-argument', message });
    expect(openai.chatRequests).toHaveLength(0);
    expect(db.data(LIMIT_DOC)).toBeUndefined();
  });

  test('six words with punctuation between them are allowed', async () => {
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'Nie wiem , czego się boję – no' });
    expect(openai.chatRequests).toHaveLength(1);
  });
});

describe('explaining', () => {
  test('asks OpenAI with a strict schema and returns the explanation', async () => {
    openai.replyWith(JSON.stringify(KOT));

    const result = await ask({ text: 'Kota,', context: '  Nie   mam kota. ' });

    expect(result).toEqual({ explanation: EXPLAINED_KOT });
    expect(openai.apiKeys).toEqual([OPENAI_KEY]);
    expect(userMessage()).toEqual({ text: 'kota', context: 'Nie mam kota.' });
    expect(openai.chatRequests[0].response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { strict: true },
    });
  });

  test('a failed or malformed answer is an internal error', async () => {
    openai.replyWith('{"kind":"lexeme","lexeme":null}');
    const error = await rejection(ask({ text: 'kota' }));
    expect(error.code).toBe('internal');
    expect(db.childPaths(CACHE)).toEqual([]);
  });

  test('fails with failed-precondition when no OpenAI key is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const error = await rejection(ask({ text: 'kota' }));
    expect(error.code).toBe('failed-precondition');
  });
});

describe('cache', () => {
  test('the same text in the same sentence is answered from the cache, for anyone', async () => {
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'kota', context: 'Nie mam kota.' });

    const other = createUser('learner-2');
    const again = await ask({ text: 'Kota!', context: 'Nie mam kota.' }, other);

    expect(again).toEqual({ explanation: EXPLAINED_KOT });
    expect(openai.chatRequests).toHaveLength(1);
    expect(db.data(`userRateLimits/${other.uid}`)).toBeUndefined();
  });

  test('a different sentence is a different explanation', async () => {
    openai.replyAlways(() => JSON.stringify(KOT));
    await ask({ text: 'kota', context: 'Nie mam kota.' });
    await ask({ text: 'kota', context: 'Widzę kota.' });
    expect(openai.chatRequests).toHaveLength(2);
  });

  test('stores neither the sentence nor who asked', async () => {
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'kota', context: 'Mój prywatny dziennik: nie mam kota.' });

    const [path] = db.childPaths(CACHE);
    expect(path).toMatch(/^translationExplanations\/[0-9a-f]{64}$/);
    const stored = JSON.stringify(db.data(path));
    expect(stored).not.toContain('dziennik');
    expect(stored).not.toContain(learner.uid);
  });

  test('cached explanations are served while AI is switched off', async () => {
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'kota' });
    db.seed('config/killSwitch', { aiDisabled: true });

    expect(await ask({ text: 'kota' })).toEqual({ explanation: EXPLAINED_KOT });
  });

  test('an explanation still arrives when caching it fails', async () => {
    openai.replyWith(JSON.stringify(KOT));
    db.failWrites({ op: 'create' });
    expect(await ask({ text: 'kota' })).toEqual({ explanation: EXPLAINED_KOT });
  });
});

describe('cost limits', () => {
  test('each new explanation spends one of the day’s allowance', async () => {
    openai.replyAlways(() => JSON.stringify(KOT));
    await ask({ text: 'kota' });
    await ask({ text: 'psa' });
    expect(db.data(LIMIT_DOC)).toMatchObject({
      explanationsDate: utcDate(),
      explanationsUsed: 2,
    });
  });

  test('refuses once the day’s explanations are used up, saying when they reset', async () => {
    db.seed(LIMIT_DOC, {
      explanationsDate: utcDate(),
      explanationsUsed: MAX_EXPLANATIONS_PER_DAY,
    });

    const error = await rejection(ask({ text: 'kota' }));
    expect(error.code).toBe('resource-exhausted');
    expect(error.message).toBe(
      `EXPLAIN_LIMIT_DAILY:${new Date(Date.parse(utcDate()) + DAY).toISOString()}`
    );
    expect(openai.chatRequests).toHaveLength(0);
  });

  test('yesterday’s use does not count', async () => {
    db.seed(LIMIT_DOC, {
      explanationsDate: utcDate(Date.now() - DAY),
      explanationsUsed: MAX_EXPLANATIONS_PER_DAY,
    });
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'kota' });
    expect(db.data(LIMIT_DOC)).toMatchObject({ explanationsUsed: 1 });
  });

  test('keeps the translation counters on the shared limits document', async () => {
    db.seed(LIMIT_DOC, { dailyCharsUsed: 40, dailyCharsDate: utcDate(), recentRequests: [] });
    openai.replyWith(JSON.stringify(KOT));
    await ask({ text: 'kota' });
    expect(db.data(LIMIT_DOC)).toMatchObject({ dailyCharsUsed: 40, explanationsUsed: 1 });
  });

  test('the AI kill switch blocks learners before anything is spent', async () => {
    db.seed('config/killSwitch', { aiDisabled: true });
    const error = await rejection(ask({ text: 'kota' }));
    expect(error.code).toBe('unavailable');
    expect(openai.chatRequests).toHaveLength(0);
    expect(db.data(LIMIT_DOC)).toBeUndefined();
  });

  test('admins skip the kill switch and the allowance', async () => {
    db.seed('config/killSwitch', { aiDisabled: true });
    db.seed(`userRateLimits/${admin.uid}`, {
      explanationsDate: utcDate(),
      explanationsUsed: MAX_EXPLANATIONS_PER_DAY,
    });
    openai.replyWith(JSON.stringify(KOT));

    expect(await ask({ text: 'kota' }, admin)).toEqual({ explanation: EXPLAINED_KOT });
  });
});

describe('toExplanation', () => {
  test('drops grammar that does not belong to the part of speech and caps the synonyms', () => {
    const answer = toExplanation({
      ...KOT,
      lexeme: {
        ...KOT.lexeme,
        partOfSpeech: 'adjective',
        aspect: 'perfective',
        synonyms: Array.from({ length: 5 }, (_, i) => ({ word: `s${i}`, nuance: 'n' })),
      },
    });
    expect(answer).toMatchObject({
      kind: 'lexeme',
      lexeme: { gender: null, genitiveSingular: null, aspect: null },
    });
    expect(answer.kind === 'lexeme' && answer.lexeme.synonyms).toHaveLength(3);
  });

  test('reads a phrase breakdown and skips incomplete expressions', () => {
    expect(
      toExplanation({
        kind: 'phrase',
        reason: null,
        lexeme: null,
        phrase: {
          words: [
            { text: 'mój', lemma: 'mój', partOfSpeech: 'pronoun', formNote: null, gloss: 'my' },
            { text: 'kot', lemma: 'kot', partOfSpeech: 'noun', formNote: null, gloss: 'cat' },
          ],
          expressions: [{ text: 'x', lemma: '', translation: 'y' }],
        },
      })
    ).toEqual({
      kind: 'phrase',
      words: [
        { text: 'mój', lemma: 'mój', partOfSpeech: 'pronoun', formNote: null, gloss: 'my' },
        { text: 'kot', lemma: 'kot', partOfSpeech: 'noun', formNote: null, gloss: 'cat' },
      ],
      expressions: [],
    });
  });

  test('gives "none" a reason even when the model left it out', () => {
    expect(toExplanation({ kind: 'none', reason: null })).toEqual({
      kind: 'none',
      reason: 'Nothing to explain here.',
    });
  });
});
