/**
 * "More about this word": the button in the tap and selection tooltips, and the sheet it
 * opens with the explanation from the explainTranslation Cloud Function (faked).
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { renderTappableText } from '../../src/lib/renderTappableText';
import { ExplainTranslationProvider } from '../../src/contexts/ExplainTranslationContext';
import { AuthContext } from '../../src/contexts/AuthContext';
import { VocabularyContext, type VocabularyContextType } from '../../src/contexts/review';
import type { Explanation, LexemeExplanation } from '../../src/lib/explainTranslation';
import { clearSavedExplanations } from '../../src/lib/savedExplanations';
import { clearUserData } from '../../src/lib/offlineDb/userSync';
import type { VocabularyCardReviewData, VocabularyWord } from '../../src/types/vocabulary';
import { resetCallables, serveCallable } from './support/fakeFunctions';
import { fakeTranslateServer, functionsError } from './support/translateServer';
import { mouseDrag, renderInApp, settle, tap } from './support/app';
import { deferred } from '../hooks/support/deferred';
import { fsrsCard, inDays, State } from '../helpers/fsrs';

vi.mock('firebase/functions', () => import('./support/fakeFunctions'));

const SENTENCE = 'Nie mam kota, bo boję się psów.';

const KOT: LexemeExplanation = {
  lemma: 'kot',
  lemmaTranslation: 'cat',
  partOfSpeech: 'noun',
  formNote: "genitive singular, after 'nie mam'",
  gender: 'masculine',
  genitiveSingular: 'kota',
  aspect: null,
  aspectPartner: null,
  presentForms: null,
  derivedFrom: null,
  contextNuance: 'The animal.',
  alternativeReading: null,
  synonyms: [{ word: 'kocur', nuance: 'A tomcat; colloquial.' }],
};

const lexeme = (overrides: Partial<LexemeExplanation> = {}): Explanation => ({
  kind: 'lexeme',
  lexeme: { ...KOT, ...overrides },
});

let requests: Array<{ text: string; context?: string }>;
let reply: (request: { text: string }) => Promise<{ explanation: Explanation }>;

beforeEach(() => {
  resetCallables();
  clearSavedExplanations();
  fakeTranslateServer({ kota: 'cat', boję: 'I am afraid', 'boję się': 'I am afraid' });
  requests = [];
  reply = async () => ({ explanation: lexeme() });
  serveCallable<{ text: string; context?: string }, { explanation: Explanation }>(
    'explainTranslation',
    (request) => {
      requests.push(request);
      return reply(request);
    }
  );
});

const goOffline = (offline: boolean) => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !offline });
  act(() => {
    window.dispatchEvent(new Event(offline ? 'offline' : 'online'));
  });
};

afterEach(() => goOffline(false));

interface Deck {
  customWords?: VocabularyWord[];
  systemWords?: VocabularyWord[];
  /** Review data per word id, in the one direction the fake deck has. */
  cards?: Record<string, VocabularyCardReviewData>;
}

function fakeVocabulary({ customWords = [], systemWords = [], cards = {} }: Deck) {
  const updateStore = vi.fn(async () => {});
  const store = { cards, reviewedToday: [], newCardsToday: [], lastReviewDate: '' };
  const value = {
    progress: { stores: { 'pl-en': store }, updateStore },
    words: [...customWords, ...systemWords],
    customWords,
    systemWords,
    setCustomWords: vi.fn(),
    setSystemWords: vi.fn(),
  } as unknown as VocabularyContextType;
  return { value, updateStore };
}

function renderSentence({ deck = {}, signedIn = true }: { deck?: Deck; signedIn?: boolean } = {}) {
  const vocabulary = fakeVocabulary(deck);
  const Wrap = ({ children }: { children: ReactNode }) => (
    <VocabularyContext.Provider value={vocabulary.value}>
      <ExplainTranslationProvider>{children}</ExplainTranslationProvider>
    </VocabularyContext.Provider>
  );
  const sentence = (
    <div>{renderTappableText(SENTENCE, { sentenceContext: SENTENCE, sentenceId: 's-1' })}</div>
  );
  const view = renderInApp(
    signedIn ? (
      <Wrap>{sentence}</Wrap>
    ) : (
      <AuthContext.Provider
        value={{
          user: null as unknown as User,
          loading: false,
          isAdmin: false,
          checkingAdmin: false,
          signInWithGoogle: async () => {},
          signOut: async () => {},
        }}
      >
        <Wrap>{sentence}</Wrap>
      </AuthContext.Provider>
    )
  );
  return { ...view, updateStore: vocabulary.updateStore };
}

const word = (text: string) => screen.getByText(text, { selector: '[data-word-index]' });
const moreButton = () => screen.queryByRole('button', { name: /^More about this/ });
const sheet = () => screen.getByRole('dialog', { name: 'kota' });

async function openFor(text: string) {
  tap(word(text));
  await settle();
  fireEvent.click(moreButton()!);
  await settle();
}

describe('the button', () => {
  test('appears in a tapped word’s tooltip and not when only hovering', async () => {
    renderSentence();

    fireEvent.mouseEnter(word('kota,'));
    await settle();
    expect(screen.getByRole('tooltip')).toHaveTextContent('cat');
    expect(moreButton()).not.toBeInTheDocument();
    fireEvent.mouseLeave(word('kota,'));

    tap(word('kota,'));
    await settle();
    expect(screen.getByRole('button', { name: 'More about this word' })).toBeInTheDocument();
  });

  test('appears for a selected phrase of up to six words', async () => {
    renderSentence();

    mouseDrag(word('boję'), word('się'));
    await settle();

    expect(screen.getByRole('button', { name: 'More about this phrase' })).toBeInTheDocument();
  });

  test('is hidden for a selection of more than six words', async () => {
    renderSentence();

    mouseDrag(
      word('Nie'),
      word('mam'),
      word('kota,'),
      word('bo'),
      word('boję'),
      word('się'),
      word('psów.')
    );
    await settle();

    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    expect(moreButton()).not.toBeInTheDocument();
  });

  test('is hidden for guests', async () => {
    renderSentence({ signedIn: false });
    tap(word('kota,'));
    await settle();
    expect(moreButton()).not.toBeInTheDocument();
  });

  test('is disabled offline until the explanation has been saved on the device', async () => {
    renderSentence();
    tap(word('kota,'));
    await settle();

    goOffline(true);
    expect(
      screen.getByRole('button', { name: 'More about this word (needs a connection)' })
    ).toBeDisabled();

    goOffline(false);
    await settle();
    fireEvent.click(moreButton()!);
    await settle();
    fireEvent.click(within(sheet()).getByRole('button', { name: 'close' }));
    await settle();

    goOffline(true);
    tap(word('kota,'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'More about this word' }));
    await settle();
    expect(within(sheet()).getByText('kot')).toBeInTheDocument();
    expect(requests).toHaveLength(1);
  });
});

describe('the sheet', () => {
  test('asks only once the button is pressed, then shows the base form and its grammar', async () => {
    const answer = deferred<{ explanation: Explanation }>();
    reply = () => answer.promise;
    renderSentence();

    tap(word('kota,'));
    await settle();
    expect(requests).toEqual([]);

    fireEvent.click(moreButton()!);
    await settle();
    expect(requests).toEqual([{ text: 'kota', context: SENTENCE }]);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(
      within(sheet()).getByRole('status', { name: 'Loading explanation' })
    ).toBeInTheDocument();
    expect(sheet()).toHaveTextContent('cat');

    await act(async () => answer.resolve({ explanation: lexeme() }));

    const content = sheet();
    expect(within(content).getByText('kot')).toBeInTheDocument();
    expect(within(content).getByText('noun · masculine')).toBeInTheDocument();
    expect(content).toHaveTextContent("kota: genitive singular, after 'nie mam'");
    expect(content).toHaveTextContent('Genitivekota');
    expect(content).toHaveTextContent('kocur – A tomcat; colloquial.');
  });

  test('shows a verb’s aspect pair and forms', async () => {
    reply = async () => ({
      explanation: lexeme({
        lemma: 'bać się',
        lemmaTranslation: 'to be afraid',
        partOfSpeech: 'verb',
        gender: null,
        genitiveSingular: null,
        aspect: 'imperfective',
        aspectPartner: 'przestraszyć się',
        presentForms: 'boję się, boi się',
        formNote: '1st person singular present',
        synonyms: [],
      }),
    });
    renderSentence();

    tap(word('boję'));
    await settle();
    fireEvent.click(moreButton()!);
    await settle();

    const content = screen.getByRole('dialog', { name: 'boję' });
    expect(within(content).getByText('bać się')).toBeInTheDocument();
    expect(content).toHaveTextContent('Aspectimperfective');
    expect(content).toHaveTextContent('Aspect pairprzestraszyć się');
    expect(content).toHaveTextContent('Formsboję się, boi się');
    expect(content).not.toHaveTextContent('Similar words');
  });

  test('a phrase is explained word by word', async () => {
    reply = async () => ({
      explanation: {
        kind: 'phrase',
        words: [
          {
            text: 'boję',
            lemma: 'bać się',
            partOfSpeech: 'verb',
            formNote: '1st sg',
            gloss: 'fear',
          },
          { text: 'psów', lemma: 'pies', partOfSpeech: 'noun', formNote: 'gen. pl', gloss: 'dogs' },
        ],
        expressions: [],
      },
    });
    const { openAddToVocabulary } = renderSentence();

    mouseDrag(word('boję'), word('się'), word('psów.'));
    await settle();
    fireEvent.click(moreButton()!);
    await settle();

    const content = screen.getByRole('dialog', { name: 'boję się psów.' });
    expect(requests).toEqual([{ text: 'boję się psów.', context: SENTENCE }]);
    expect(content).toHaveTextContent('psów → pies – dogs');
    fireEvent.click(within(content).getByRole('button', { name: 'Add “pies” to vocabulary' }));
    expect(openAddToVocabulary).toHaveBeenCalledWith('pies', 'dogs', { partOfSpeech: 'noun' });
  });

  test('says when there is nothing to explain', async () => {
    reply = async () => ({ explanation: { kind: 'none', reason: 'A name, not a word.' } });
    renderSentence();
    await openFor('kota,');
    expect(sheet()).toHaveTextContent('A name, not a word.');
  });

  test('a failure can be retried', async () => {
    reply = async () => {
      throw functionsError('internal', 'Failed to parse AI response.');
    };
    renderSentence();
    await openFor('kota,');

    expect(within(sheet()).getByRole('alert')).toHaveTextContent("Couldn't load the explanation.");
    reply = async () => ({ explanation: lexeme() });
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Try again' }));
    await settle();
    expect(within(sheet()).getByText('kot')).toBeInTheDocument();
  });

  test('says when the day’s explanations are used up, with no retry', async () => {
    reply = async () => {
      throw functionsError('resource-exhausted', 'EXPLAIN_LIMIT_DAILY:2026-11-30T00:00:00.000Z');
    };
    renderSentence();
    await openFor('kota,');

    expect(within(sheet()).getByRole('alert')).toHaveTextContent(
      "You've used today's explanations."
    );
    expect(within(sheet()).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  test('says when explanations are paused', async () => {
    reply = async () => {
      throw functionsError('unavailable', 'paused');
    };
    renderSentence();
    await openFor('kota,');
    expect(within(sheet()).getByRole('alert')).toHaveTextContent(
      'Explanations are temporarily unavailable.'
    );
  });

  test('opening the same word again uses the saved explanation', async () => {
    renderSentence();
    await openFor('kota,');
    fireEvent.click(within(sheet()).getByRole('button', { name: 'close' }));
    await settle();

    await openFor('kota,');
    expect(within(sheet()).getByText('kot')).toBeInTheDocument();
    expect(requests).toHaveLength(1);
  });

  test('signing out forgets saved explanations', async () => {
    renderSentence();
    await openFor('kota,');
    await act(() => clearUserData());
    fireEvent.click(within(sheet()).getByRole('button', { name: 'close' }));
    await settle();

    await openFor('kota,');
    expect(requests).toHaveLength(2);
  });
});

describe('the base form and the deck', () => {
  const kot = (id: number | string, english = 'cat'): VocabularyWord => ({
    id,
    polish: 'kot',
    english,
  });

  test('offers to add the base form with its part of speech and gender', async () => {
    const { openAddToVocabulary } = renderSentence();
    await openFor('kota,');

    fireEvent.click(within(sheet()).getByRole('button', { name: 'Add “kot” to vocabulary' }));
    expect(openAddToVocabulary).toHaveBeenCalledWith('kot', 'cat', {
      partOfSpeech: 'noun',
      gender: 'masculine',
    });
  });

  test('a built-in word not studied yet can be studied next', async () => {
    const { updateStore } = renderSentence({ deck: { systemWords: [kot(12, 'cat; tomcat')] } });
    await openFor('kota,');

    const content = sheet();
    expect(content).toHaveTextContent('In your vocabulary: kot – cat; tomcat');
    expect(within(content).queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
    fireEvent.click(within(content).getByRole('button', { name: 'Study next' }));
    expect(updateStore).toHaveBeenCalledTimes(1);
  });

  test('a word already studied can be reviewed again', async () => {
    const { updateStore } = renderSentence({
      deck: {
        customWords: [kot('custom-1')],
        cards: {
          'custom-1': {
            wordId: 'custom-1',
            fsrsCard: fsrsCard(State.Review, inDays(3)),
          } as unknown as VocabularyCardReviewData,
        },
      },
    });
    await openFor('kota,');

    fireEvent.click(within(sheet()).getByRole('button', { name: 'Review again' }));
    expect(updateStore).toHaveBeenCalledTimes(1);
  });
});
