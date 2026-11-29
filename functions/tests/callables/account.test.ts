/**
 * Admin tools for learners' data requests: exportAccountData and deleteAccount.
 */
import { describe, expect, test, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/https';
import { deleteAccount } from '../../src/callables/deleteAccount.js';
import { exportAccountData } from '../../src/callables/exportAccountData.js';
import { AUDIO_BUCKET, DEFAULT_BUCKET } from '../../src/shared/config.js';
import { auth, createUser, db, installFakes, storage, type TestUser } from '../support/sdk.js';
import { call } from '../support/invoke.js';
import { installTestClock } from '../support/clock.js';

vi.mock('firebase-admin/app', () => import('../support/sdk.js').then((m) => m.adminApp));
vi.mock('firebase-admin/firestore', () =>
  import('../support/sdk.js').then((m) => m.adminFirestore)
);
vi.mock('firebase-admin/storage', () => import('../support/sdk.js').then((m) => m.adminStorage));
vi.mock('firebase-admin/auth', () => import('../support/sdk.js').then((m) => m.adminAuth));

installFakes();
installTestClock();

const learner = createUser('learner-1');
const other = createUser('learner-2');
const admin = createUser('admin-1', { admin: true });
const otherAdmin = createUser('admin-2', { admin: true });
const LEARNER_EMAIL = 'learner-1@example.com';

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

const file = { data: Buffer.from('x') };

/** A learner with settings, a custom card, a book with a chapter, a usage record and files. */
function seedAccount(uid: string) {
  db.seed(`users/${uid}/data/appSettings`, { autoPlayAudio: true });
  db.seed(`users/${uid}/customVocabulary/w1`, { polish: 'kot', english: 'cat' });
  db.seed(`users/${uid}/books/b1`, { title: 'Pan Tadeusz', userId: uid });
  db.seed(`users/${uid}/books/b1/chapters/c1`, { text: 'Litwo! Ojczyzno moja!' });
  db.seed(`userRateLimits/${uid}`, { audioItemsUsed: 1 });
  storage.seed(DEFAULT_BUCKET, `books/users/${uid}/b1/book.pdf`, file);
  storage.seed(DEFAULT_BUCKET, `audio/users/${uid}/a1/clip.mp3`, file);
  storage.seed(DEFAULT_BUCKET, `audio/users/${uid}/cards/vocabulary/w1.mp3`, file);
  storage.seed(DEFAULT_BUCKET, `audio/users/${uid}/pending/a2/next.mp3`, file);
}

const leftoversOf = (uid: string) => [
  ...[...db.docs.keys()].filter((p) => p.includes(uid)),
  ...[...storage.files.keys()].filter((k) => k.includes(uid)),
];

type Caller = (data: { account: string }, user?: TestUser) => Promise<unknown>;

describe.each<[string, Caller]>([
  ['deleteAccount', (data, user) => call(deleteAccount, data, user)],
  ['exportAccountData', (data, user) => call(exportAccountData, data, user)],
])('%s access', (_name, send) => {
  test('rejects signed-out callers and learners, even for their own account', async () => {
    seedAccount(learner.uid);
    expect((await rejection(send({ account: LEARNER_EMAIL }))).code).toBe('permission-denied');
    expect((await rejection(send({ account: LEARNER_EMAIL }, learner))).code).toBe(
      'permission-denied'
    );
    expect(db.writes).toEqual([]);
  });

  test.each([[''], ['  '], ['users/learner-1'], [42]])('rejects the account %j', async (bad) => {
    const error = await rejection(send({ account: bad as string }, admin));
    expect(error.code).toBe('invalid-argument');
  });

  test('says when no account has the email', async () => {
    const error = await rejection(send({ account: 'nobody@example.com' }, admin));
    expect(error.code).toBe('not-found');
  });
});

describe('deleteAccount', () => {
  const remove = (account: string) => call(deleteAccount, { account }, admin);

  test("deletes the learner's documents, files, usage record and sign-in", async () => {
    seedAccount(learner.uid);

    await expect(remove(LEARNER_EMAIL)).resolves.toEqual({ uid: learner.uid });

    expect(leftoversOf(learner.uid)).toEqual([]);
    await expect(auth.getUser(learner.uid)).rejects.toMatchObject({
      code: 'auth/user-not-found',
    });
  });

  test("leaves other learners' data and built-in content alone", async () => {
    seedAccount(learner.uid);
    seedAccount(other.uid);
    db.seed('vocabulary/v1', { polish: 'pies', translations: { pies: 'dog' } });
    storage.seed(AUDIO_BUCKET, 'vocabulary/v1.mp3', file);

    await remove(learner.uid);

    expect(db.data('vocabulary/v1')).toBeDefined();
    expect(storage.file(AUDIO_BUCKET, 'vocabulary/v1.mp3')).toBeDefined();
    expect(leftoversOf(other.uid)).toHaveLength(9);
    await expect(auth.getUser(other.uid)).resolves.toMatchObject({ uid: other.uid });
  });

  test('finishes a deletion by uid after the sign-in was already removed', async () => {
    seedAccount(learner.uid);
    await auth.deleteUser(learner.uid);

    await expect(remove(learner.uid)).resolves.toEqual({ uid: learner.uid });
    expect(leftoversOf(learner.uid)).toEqual([]);
  });

  test('keeps the sign-in when deleting the data fails, so it can be retried', async () => {
    seedAccount(learner.uid);
    db.failWrites({ op: 'delete', path: `users/${learner.uid}/data/appSettings` });

    await expect(remove(LEARNER_EMAIL)).rejects.toThrow('write failed');
    await expect(auth.getUser(learner.uid)).resolves.toMatchObject({ uid: learner.uid });
  });

  test('refuses to delete an admin', async () => {
    seedAccount(otherAdmin.uid);

    const error = await rejection(remove('admin-2@example.com'));

    expect(error.code).toBe('failed-precondition');
    expect(leftoversOf(otherAdmin.uid)).toHaveLength(9);
  });
});

describe('exportAccountData', () => {
  const exportFor = (account: string) => call(exportAccountData, { account }, admin);

  test("returns every document of the learner's, book chapters included", async () => {
    seedAccount(learner.uid);
    seedAccount(other.uid);

    const result = await exportFor(LEARNER_EMAIL);

    expect(result).toEqual({
      exportedAt: new Date().toISOString(),
      userId: learner.uid,
      email: LEARNER_EMAIL,
      documents: {
        'data/appSettings': { autoPlayAudio: true },
        'customVocabulary/w1': { polish: 'kot', english: 'cat' },
        'books/b1': { title: 'Pan Tadeusz', userId: learner.uid },
        'books/b1/chapters/c1': { text: 'Litwo! Ojczyzno moja!' },
      },
      records: { userRateLimits: { audioItemsUsed: 1 } },
    });
    expect(db.writes).toEqual([]);
  });

  test('writes timestamps as ISO strings', async () => {
    const when = new Date('2026-11-01T12:00:00.000Z');
    db.seed(`users/${learner.uid}/data/appSettings`, {
      updatedAt: { toDate: () => when },
      nested: [{ at: { toDate: () => when } }],
    });

    const result = await exportFor(learner.uid);

    expect(result.documents['data/appSettings']).toEqual({
      updatedAt: '2026-11-01T12:00:00.000Z',
      nested: [{ at: '2026-11-01T12:00:00.000Z' }],
    });
  });
});
