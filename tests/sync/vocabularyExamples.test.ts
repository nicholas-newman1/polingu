import { describe, expect, test, vi } from 'vitest';
import {
  addVocabularyExamples,
  hasExampleSentence,
} from '../../src/lib/storage/vocabularyExamples';
import { customVocabularyStorage } from '../../src/lib/storage/customVocabulary';
import { syncPendingCustomCards } from '../../src/lib/storage/createCustomCollectionStorage';
import { contentDb } from '../../src/lib/offlineDb/contentDb';
import type { CustomVocabularyWord, VocabularyWord } from '../../src/types/vocabulary';
import { remote } from './support/fakeFirestore';
import { network, setupSyncTests, signIn, userPath } from './support/harness';

vi.mock('firebase/firestore', () => import('./support/fakeFirestore'));

setupSyncTests();

const kot: VocabularyWord = { id: 1, polish: 'kot', english: 'cat' };
const kawa: VocabularyWord = { id: 'custom_1', polish: 'kawa', english: 'coffee', isCustom: true };
const sleeps = { id: 'e1', polish: 'Kot śpi.', english: 'The cat sleeps.' };
const eats = { id: 'e2', polish: 'Kot je.', english: 'The cat eats.' };

describe('hasExampleSentence', () => {
  test.each([
    ['no list', undefined, false],
    ['an empty list', [], false],
    ['a sentence without English', [{ polish: 'Kot śpi.', english: ' ' }], false],
    ['a full sentence', [sleeps], true],
  ])('with %s', (_case, examples, expected) => {
    expect(hasExampleSentence({ examples })).toBe(expected);
  });
});

describe('addVocabularyExamples', () => {
  test('keeps examples this device has not seen yet', async () => {
    signIn();
    remote.seed('vocabulary/1', { ...kot, examples: [sleeps], audioUrl: 'kot.mp3' });

    expect(await addVocabularyExamples(kot, [eats])).toEqual([sleeps, eats]);
    expect(remote.get('vocabulary/1')).toEqual({
      ...kot,
      examples: [sleeps, eats],
      audioUrl: 'kot.mp3',
    });
  });

  test('saving the same sentences again adds nothing', async () => {
    signIn();
    remote.seed('vocabulary/1', { ...kot });

    await addVocabularyExamples(kot, [sleeps]);
    await addVocabularyExamples(kot, [{ ...sleeps, id: 'another-id' }, eats]);
    expect(remote.get('vocabulary/1')?.examples).toEqual([sleeps, eats]);
  });

  test('a sentence the word has only the Polish of is still added', async () => {
    signIn();
    const polishOnly = { id: 'e0', polish: sleeps.polish, english: '' };
    remote.seed('vocabulary/1', { ...kot, examples: [polishOnly] });

    expect(await addVocabularyExamples(kot, [sleeps])).toEqual([polishOnly, sleeps]);
  });

  test('a custom word is saved among the learner’s own words', async () => {
    signIn('learner-a');
    const path = userPath('learner-a', 'customVocabulary', 'custom_1');
    remote.seed(path, { ...kawa });

    await addVocabularyExamples(kawa, [{ id: 'e1', polish: 'Piję kawę.', english: 'I drink it.' }]);
    expect(remote.get(path)?.examples).toHaveLength(1);
    expect(remote.get('vocabulary/custom_1')).toBeUndefined();
  });

  test('a custom word edited offline keeps its unsynced edit and gets the examples', async () => {
    signIn('learner-a');
    const path = userPath('learner-a', 'customVocabulary', 'custom_1');
    remote.seed(path, { ...kawa });
    network.goOffline();
    await customVocabularyStorage.add({ ...kawa, english: 'black coffee' } as CustomVocabularyWord);
    network.goOnline();

    await addVocabularyExamples(kawa, [sleeps]);
    await syncPendingCustomCards();
    expect(remote.get(path)).toEqual({ ...kawa, english: 'black coffee', examples: [sleeps] });
  });

  test('a built-in word’s offline copy gets the examples too', async () => {
    signIn();
    remote.seed('vocabulary/1', { ...kot });
    await contentDb.vocabulary.put(kot);

    await addVocabularyExamples(kot, [sleeps]);
    expect(await contentDb.vocabulary.get(1)).toEqual({ ...kot, examples: [sleeps] });
  });

  test('fails without bringing back a word that was deleted', async () => {
    signIn();
    await expect(addVocabularyExamples(kot, [sleeps])).rejects.toThrow('no longer exists');
    expect(remote.get('vocabulary/1')).toBeUndefined();
  });

  test('fails offline and leaves the offline copy alone', async () => {
    signIn();
    remote.seed('vocabulary/1', { ...kot });
    await contentDb.vocabulary.put(kot);
    network.goOffline();

    await expect(addVocabularyExamples(kot, [sleeps])).rejects.toThrow();
    expect(await contentDb.vocabulary.get(1)).toEqual(kot);
  });
});
