/** Saying the answer aloud before it is revealed, on English → Polish sentence reviews. */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { act } from '@testing-library/react';
import { click, elapse, renderApp, settle, setupReviewUi, until } from './support/app';
import { seed, sentence, storedDoc } from './support/content';
import { reviewSession, sentenceText } from './support/session';
import { browser } from './support/browser';
import { microphone } from '../../helpers/microphone';

vi.mock('firebase/firestore', () => import('../../sync/support/fakeFirestore'));
vi.mock('firebase/auth', () => import('./support/fakeAuth'));
vi.mock('firebase/functions', () => import('./support/fakeCloud'));
vi.mock('firebase/storage', () => import('./support/fakeCloud'));
vi.mock('../../../src/lib/utils/shuffleArray', () => import('./support/inOrder'));

setupReviewUi();
beforeEach(() => microphone.install());

const CARD_AUDIO = 'https://audio.test/s1.mp3';
const kot = sentence('s1', 'Mam kota.', 'I have a cat.', { audioUrl: CARD_AUDIO });
const kawa = sentence('s2', 'Lubię kawę.', 'I like coffee.');

async function openDeck({
  speakFirst = true,
  autoPlayAudio = false,
  path = '/sentences/production',
} = {}) {
  seed.sentences(kot, kawa);
  seed.userDoc('appSettings', { speakFirst, autoPlayAudio });
  const { page } = renderApp(path);
  await until(() => page.getByRole('button', { name: /^Reveal/ }));
  await settle();
  const button = (name: string | RegExp) => page.getByRole('button', { name });

  return {
    page,
    button,
    session: reviewSession(page),
    /** Says the answer, which reveals it. */
    speak: async () => {
      click(button('Say it in Polish'));
      click(await until(() => button(/^Done/)));
      await until(() => button('You'));
    },
  };
}

const lastPlayed = () => browser.played.at(-1);

describe('saying answers aloud first', () => {
  test('is off until turned on, and the choice is remembered', async () => {
    const { page, button } = await openDeck({ speakFirst: false });
    expect(button('Reveal Answer')).toBeInTheDocument();
    expect(page.queryByRole('button', { name: 'Say it in Polish' })).toBeNull();

    click(button('Say answers aloud first'));
    expect(button('Say it in Polish')).toBeInTheDocument();
    expect(page.queryByRole('button', { name: 'Reveal Answer' })).toBeNull();
    await settle();
    expect(storedDoc('appSettings')).toMatchObject({ speakFirst: true });

    click(button('Stop saying answers aloud first'));
    expect(button('Reveal Answer')).toBeInTheDocument();
  });

  test('reveals the answer once it has been said, to compare with the card', async () => {
    const { page, button, session } = await openDeck();
    click(button('Say it in Polish'));
    await until(() => button('Done · 0:00'));
    expect(microphone.isOn()).toBe(true);
    await elapse(4_000);
    expect(session.hasRatingButtons()).toBe(false);

    click(button('Done · 0:04'));
    await until(() => sentenceText(page, 'Mam kota.'));
    expect(microphone.isOn()).toBe(false);
    expect(session.hasRatingButtons()).toBe(true);
    expect(browser.played).toEqual([]);

    // One at a time, so the two can be told apart.
    click(button('You'));
    expect([...microphone.objectUrls.keys()]).toEqual([lastPlayed()]);
    expect(button('You')).toHaveAttribute('aria-pressed', 'true');
    click(button('Polish'));
    expect(lastPlayed()).toBe(CARD_AUDIO);
    expect(button('You')).toHaveAttribute('aria-pressed', 'false');
    expect(button('Polish')).toHaveAttribute('aria-pressed', 'true');
    click(button('You'));
    expect(button('Polish')).toHaveAttribute('aria-pressed', 'false');
    click(button('You'));
    expect(button('You')).toHaveAttribute('aria-pressed', 'false');
  });

  test("plays the card's audio after the answer, when that is turned on", async () => {
    const { button, speak } = await openDeck({ autoPlayAudio: true });
    expect(browser.played).toEqual([]);
    await speak();
    await until(() => expect(browser.played).toEqual([CARD_AUDIO]));
    expect(button('Polish')).toHaveAttribute('aria-pressed', 'true');
  });

  test("starting to speak stops the card's audio, so it isn't recorded too", async () => {
    const { button } = await openDeck();
    click(button('Play audio'));
    expect(button('Stop audio')).toBeInTheDocument();
    click(button('Say it in Polish'));
    expect(button('Play audio')).toBeInTheDocument();
    await until(() => button(/^Done/));
  });

  test('can be skipped for a card, even while recording', async () => {
    const { page, button, session } = await openDeck();
    click(button('Say it in Polish'));
    await until(() => button(/^Done/));
    click(button('Reveal without speaking'));

    await settle();
    expect(sentenceText(page, 'Mam kota.')).toBeInTheDocument();
    expect(session.hasRatingButtons()).toBe(true);
    expect(microphone.isOn()).toBe(false);
    expect(page.queryByRole('button', { name: 'You' })).toBeNull();
    expect(microphone.objectUrls.size).toBe(0);
  });

  test('throws the recording away with the card', async () => {
    const { page, button, session, speak } = await openDeck();
    await speak();
    expect(microphone.objectUrls.size).toBe(1);
    await session.rate('Good');

    expect(page.getByText('I like coffee.')).toBeInTheDocument();
    expect(microphone.objectUrls.size).toBe(0);
    await speak();
    // This card has no audio of its own to compare with.
    expect(page.queryByRole('button', { name: 'Polish' })).toBeNull();
    expect(button('You')).toBeInTheDocument();
  });

  test('a card gone back to shows its answer without a recording', async () => {
    const { page, session, speak } = await openDeck();
    await speak();
    await session.rate('Good');
    session.goBack();
    expect(sentenceText(page, 'Mam kota.')).toBeInTheDocument();
    expect(page.queryByRole('button', { name: 'You' })).toBeNull();
    expect(page.queryByRole('button', { name: 'Say it in Polish' })).toBeNull();
  });

  test('a blocked microphone says what to do, and the answer can still be revealed', async () => {
    microphone.failure = 'NotAllowedError';
    const { page, button } = await openDeck();
    click(button('Say it in Polish'));
    expect(await until(() => page.getByRole('alert'))).toHaveTextContent(/blocked/);
    click(button('Reveal without speaking'));
    expect(sentenceText(page, 'Mam kota.')).toBeInTheDocument();
  });

  test('is not offered from Polish to English', async () => {
    const { page, button } = await openDeck({ path: '/sentences/recognition' });
    expect(button('Reveal Answer')).toBeInTheDocument();
    expect(page.queryByRole('button', { name: /aloud first/ })).toBeNull();
  });

  test('turning it off while recording turns the microphone off', async () => {
    const { button } = await openDeck();
    click(button('Say it in Polish'));
    await until(() => button(/^Done/));
    await act(async () => click(button('Stop saying answers aloud first')));
    expect(microphone.isOn()).toBe(false);
    expect(button('Reveal Answer')).toBeInTheDocument();
  });
});
