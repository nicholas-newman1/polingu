import { describe, expect, test } from 'vitest';
import { foldForSearch, matchesSearch } from '../../src/lib/utils/foldForSearch';
import { containsWholePhrase } from '../../src/lib/utils/containsWholePhrase';
import { findWordWithSamePolish } from '../../src/lib/utils/findDuplicateCustomVocabularyPolish';
import {
  conjugationHint,
  looksLikeInfinitive,
  polishForms,
  speakableVocabulary,
  withHint,
} from '../../src/lib/utils/aspectPairs';

describe('foldForSearch', () => {
  test('lower-cases and strips every Polish diacritic, including ł', () => {
    expect(foldForSearch('ŻÓŁĆ ąęśńźŁ')).toBe('zolc aesnzl');
    expect(foldForSearch('żyrafa')).toBe('zyrafa');
  });

  test('handles text already in decomposed form', () => {
    expect(foldForSearch('żyrafa')).toBe('zyrafa');
  });
});

describe('matchesSearch', () => {
  test('finds a query typed without diacritics or in another case', () => {
    expect(matchesSearch(foldForSearch('zyraf'), 'żyrafa')).toBe(true);
    expect(matchesSearch(foldForSearch('L'), 'łódź')).toBe(true);
    expect(matchesSearch(foldForSearch('ŻYR'), 'żyrafa')).toBe(true);
  });

  test('checks every field and skips missing ones', () => {
    expect(matchesSearch('cat', 'kot', undefined, 'Cat')).toBe(true);
    expect(matchesSearch('dog', 'kot', null, 'cat')).toBe(false);
  });

  test('an empty query matches everything', () => {
    expect(matchesSearch('', 'kot')).toBe(true);
  });
});

describe('containsWholePhrase', () => {
  test('matches a whole word, ignoring case and punctuation', () => {
    expect(containsWholePhrase('Nie mam kota.', 'kota')).toBe(true);
    expect(containsWholePhrase('„Kota” nie mam!', 'KOTA')).toBe(true);
    expect(containsWholePhrase('Nie mam żółwia, ale mam psa.', 'żółwia')).toBe(true);
  });

  test('does not match part of a word', () => {
    expect(containsWholePhrase('Nie mam kota.', 'kot')).toBe(false);
    expect(containsWholePhrase('Nie mam kotka.', 'kota')).toBe(false);
  });

  test('matches a phrase of several words only in order and side by side', () => {
    expect(containsWholePhrase('Widzę mojego kota.', 'mojego kota')).toBe(true);
    expect(containsWholePhrase('Widzę kota mojego.', 'mojego kota')).toBe(false);
  });

  test('a blank phrase never matches', () => {
    expect(containsWholePhrase('Nie mam kota.', '  ')).toBe(false);
  });
});

describe('findWordWithSamePolish', () => {
  const words = [
    { id: 79, polish: 'dom' },
    { id: 'custom_1', polish: 'Kot' },
  ];

  test('finds a built-in or custom word ignoring case, spacing and punctuation', () => {
    expect(findWordWithSamePolish(words, ' DOM ')?.id).toBe(79);
    expect(findWordWithSamePolish(words, 'kot.')?.id).toBe('custom_1');
    expect(findWordWithSamePolish(words, 'pies')).toBeUndefined();
  });

  test('can leave out the word being edited', () => {
    expect(findWordWithSamePolish(words, 'kot', 'custom_1')).toBeUndefined();
  });

  test('matches either aspect of a verb card, and a new pair matches either card', () => {
    const verbs = [
      { id: 206, polish: 'robić / zrobić' },
      { id: 'custom_2', polish: 'czytać' },
    ];
    expect(findWordWithSamePolish(verbs, 'Robić')?.id).toBe(206);
    expect(findWordWithSamePolish(verbs, 'zrobić')?.id).toBe(206);
    expect(findWordWithSamePolish(verbs, 'czytać / przeczytać')?.id).toBe('custom_2');
    expect(findWordWithSamePolish(verbs, 'pisać / napisać')).toBeUndefined();
    expect(findWordWithSamePolish(verbs, 'robić się')).toBeUndefined();
  });
});

describe('aspect pair text', () => {
  test('splits a card into its forms and reads the slash as a pause', () => {
    expect(polishForms('robić / zrobić')).toEqual(['robić', 'zrobić']);
    expect(polishForms('Kot.')).toEqual(['kot']);
    expect(speakableVocabulary('robić / zrobić')).toBe('robić, zrobić');
  });

  test('recognises a single infinitive, reflexive or not', () => {
    expect(looksLikeInfinitive('cieszyć się')).toBe(true);
    expect(looksLikeInfinitive('móc')).toBe(true);
    expect(looksLikeInfinitive('robię')).toBe(false);
    expect(looksLikeInfinitive('robić / zrobić')).toBe(false);
  });

  test("builds a verb card's ja / ty hint, letting a whole-card entry win", () => {
    const forms = {
      robić: 'robię, robisz',
      zrobić: 'zrobię, zrobisz',
      'brakować / zabraknąć': '3rd person only: brakuje / zabraknie',
    };
    expect(conjugationHint('robić / zrobić', forms)).toBe('robię, robisz / zrobię, zrobisz');
    expect(conjugationHint('Robić', forms)).toBe('robię, robisz');
    expect(conjugationHint('brakować / zabraknąć', forms)).toBe(
      '3rd person only: brakuje / zabraknie'
    );
    expect(conjugationHint('czytać / przeczytać', { czytać: 'czytam, czytasz' })).toBeNull();
    expect(conjugationHint('', forms)).toBeNull();
  });

  test('puts the hint above the notes, once', () => {
    expect(withHint(undefined, 'robię, robisz')).toBe('robię, robisz');
    expect(withHint('Colloquial. ', 'robię, robisz')).toBe('robię, robisz\nColloquial.');
    expect(withHint('robię, robisz\nColloquial.', 'robię, robisz')).toBe(
      'robię, robisz\nColloquial.'
    );
    expect(withHint('  ', null)).toBeUndefined();
  });
});
