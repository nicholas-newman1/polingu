/**
 * Every collection and Storage path needs its own rule (AGENTS.md), so the rules files list
 * every place a learner's data can live. These tests fail when a rule names a learner
 * (`{userId}`) somewhere the account export and deletion tools don't reach, so a new feature
 * can't store user data that a data request would miss.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  NESTED_USER_COLLECTIONS,
  USER_KEYED_COLLECTIONS,
  userFilePrefixes,
} from '../src/shared/accountData.js';

/** The wildcard the rules use for a learner's uid. */
const USER = '{userId}';

/** Match paths in a rules file, minus the service-level wrappers. */
function matchPaths(file: string, wrappers: string[]): string[] {
  const source = readFileSync(resolve(__dirname, '../..', file), 'utf8').replace(/\/\/.*$/gm, '');
  return [...source.matchAll(/match\s+(\/\S+)\s*\{/g)]
    .map((m) => m[1])
    .filter((path) => !wrappers.includes(path));
}

const firestorePaths = matchPaths('firestore.rules', ['/databases/{database}/documents']);
const storagePaths = matchPaths('storage.rules', ['/b/{bucket}/o']);

/** Why a Firestore rule path holding a learner's data isn't covered, or null if it is. */
function firestoreGap(path: string): string | null {
  const segments = path.split('/').filter(Boolean);
  if (segments[0] === 'users' && segments[1] === USER) {
    const [collection, , nested] = segments.slice(2);
    if (!nested) return null;
    return NESTED_USER_COLLECTIONS[collection]?.includes(nested)
      ? null
      : `export doesn't read ${collection}/*/${nested}: add it to NESTED_USER_COLLECTIONS`;
  }
  if (segments.length === 2 && segments[1] === USER && USER_KEYED_COLLECTIONS.includes(segments[0]))
    return null;
  return 'not under users/{userId}: add the collection to USER_KEYED_COLLECTIONS';
}

describe('account export and deletion reach every place learner data lives', () => {
  test('the rules files are parsed', () => {
    expect(firestorePaths.filter((p) => p.includes(USER)).length).toBeGreaterThan(30);
    expect(storagePaths.filter((p) => p.includes(USER)).length).toBeGreaterThan(3);
  });

  test.each(firestorePaths.filter((p) => p.includes(USER)))('Firestore %s', (path) => {
    expect(firestoreGap(path)).toBeNull();
  });

  test.each(storagePaths.filter((p) => p.includes(USER)))('Storage %s', (path) => {
    const covered = userFilePrefixes(USER).some((prefix) => `${path.slice(1)}/`.startsWith(prefix));
    expect(covered, `deletion doesn't remove ${path}: add it to userFilePrefixes`).toBe(true);
  });

  test('no rule names a learner with a different wildcard', () => {
    const others = [...firestorePaths, ...storagePaths].filter((p) =>
      /\{(uid|user|ownerId|learnerId)\}/i.test(p)
    );
    expect(others).toEqual([]);
  });
});
