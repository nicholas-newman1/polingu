import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  accounts,
  callables,
  quiesce,
  renderApp,
  setupUiTests,
  waitForReviewData,
  LEARNER,
} from './support/app';
import {
  seedCustom,
  seedReviewedWord,
  sentence,
  serverItems,
  userPath,
  word,
} from './support/data';
import { remote } from './support/firestore';
import { findDialog, press, settle, type, waitForDialogsToClose } from './support/ui';
import { microphone } from '../../helpers/microphone';
import { network } from '../../sync/support/harness';
import { parseConversationRequest } from '../../../functions/src/shared/conversation';

vi.mock('firebase/firestore', () => import('./support/firestore'));
vi.mock('firebase/functions', () => import('./support/functions'));
vi.mock('firebase/storage', () => import('./support/storage'));
vi.mock('firebase/auth', () => import('./support/auth'));

setupUiTests();

const UID = LEARNER.uid;
const AUDIO = btoa('mp3');

const OPENING = { polish: 'Dzień dobry! Co podać?', english: 'Hello! What can I get you?' };
const ANSWER = { polish: 'Coś jeszcze?', english: 'Anything else?' };
const PHRASE = { polish: 'Czy mogę zapłacić kartą?', english: 'Can I pay by card?' };
const MISTAKE = 'Poproszę duży kawa.';
const CORRECTION = {
  said: MISTAKE,
  polish: 'Poproszę dużą kawę.',
  english: 'A large coffee, please.',
  why: 'What you ask for takes the accusative: dużą kawę.',
};
const RECAP = { wentWell: 'You ordered politely.', corrections: [CORRECTION] };

interface Request {
  action: 'transcribe' | 'reply' | 'phrase' | 'recap';
  speech?: string;
  setup?: Record<string, unknown>;
  history?: { role: string; text: string }[];
  english?: string;
}

/** How the server answers each action. A test replaces the ones it is about. */
let server: Record<Request['action'], (request: Request) => unknown>;

beforeEach(() => {
  microphone.install();
  server = {
    transcribe: () => ({ heard: MISTAKE }),
    reply: ({ history }) => ({
      ...(history!.length ? ANSWER : OPENING),
      audio: AUDIO,
      ended: false,
    }),
    phrase: () => ({ ...PHRASE, audio: AUDIO }),
    recap: () => ({ ...RECAP, corrections: [{ ...CORRECTION, audio: AUDIO }] }),
  };
  callables.set<Request>('conversation', (request) => {
    // Throws for anything the real function would refuse.
    parseConversationRequest(request);
    return server[request.action](request);
  });
});

const requests = (action: Request['action']) =>
  (callables.callsTo('conversation') as Request[]).filter((request) => request.action === action);

/** Makes the server fail as Cloud Functions reports it. */
const fail =
  (code: string, message = 'server detail') =>
  () => {
    throw Object.assign(new Error(message), { code: `functions/${code}` });
  };

/** An answer that arrives when the test says so. */
function lateAnswer() {
  let arrive!: (answer: unknown) => void;
  const answer = new Promise((resolve) => {
    arrive = resolve;
  });
  return { answer: () => answer, arrive: (value: unknown) => act(async () => arrive(value)) };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const queryButton = (name: string | RegExp) => screen.queryByRole('button', { name });
const scene = () => button(/^At a café/);
/**
 * What the controls say is going on. They follow the header, which has a status of its own.
 * (AppTree's own markers are <output> elements.)
 */
const status = () =>
  screen
    .getAllByRole('status')
    .filter(({ tagName }) => tagName !== 'OUTPUT')
    .at(-1)?.textContent;

/** The lines on screen, as a screen reader finds them. */
const conversation = () => within(screen.getByRole('log', { name: 'Conversation' }));

/** Finds text the app splits into one element per word. */
const hasText = (text: string) => (_: string, element: Element | null) =>
  element?.getAttribute('lang') === 'pl' && element.textContent === text;

const player = () =>
  vi.mocked(HTMLMediaElement.prototype.play).mock.contexts.at(-1) as HTMLAudioElement;
const playCount = () => vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
/** The clip being played reaches its end. */
const finishClip = () => act(async () => void player().dispatchEvent(new Event('ended')));

async function openPage(options?: Parameters<typeof renderApp>[1]) {
  const app = renderApp('/conversation', options);
  await screen.findByRole('heading', { name: 'Conversation', level: 1 });
  return app;
}

/** Opens the page as a learner who has said how to address them. */
async function openPageAgain() {
  remote.seed(userPath(UID, 'data', 'appSettings'), { conversationForms: 'feminine' });
  const app = await openPage();
  await waitForReviewData();
  await waitFor(() => expect(button(/^Feminine/)).toHaveAttribute('aria-pressed', 'true'));
  return app;
}

/** Waits until it is the learner's turn. */
const myTurn = () => waitFor(() => expect(status()).toBe('Tap to talk'));

/** Starts a conversation and lets the partner finish their first line. */
async function startTalking() {
  const app = await openPageAgain();
  fireEvent.click(scene());
  await myTurn();
  return app;
}

/** Records a turn and sends it. */
async function speak() {
  fireEvent.click(button('Talk'));
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
}

/** Records a turn and waits for the partner's answer to it. */
async function takeTurn() {
  await speak();
  await waitFor(() => expect(queryButton('Send')).toBeNull());
  await myTurn();
}

describe('starting a conversation', () => {
  test('asks once how to address the learner, then lets the partner speak first', async () => {
    await openPage();
    await waitForReviewData();
    fireEvent.click(scene());
    expect(screen.getByRole('alert')).toHaveTextContent('Choose one first');
    expect(callables.calls).toHaveLength(0);

    fireEvent.click(button(/^Feminine/));
    fireEvent.click(scene());
    expect(await screen.findByRole('heading', { name: 'At a café' })).toBeInTheDocument();
    await myTurn();

    expect(requests('reply')).toEqual([
      expect.objectContaining({
        history: [],
        setup: expect.objectContaining({ partner: 'woman', level: 'A1', forms: 'feminine' }),
      }),
    ]);
    expect(playCount()).toBe(1);
    await waitFor(() =>
      expect(remote.get(userPath(UID, 'data', 'appSettings'))).toMatchObject({
        conversationForms: 'feminine',
      })
    );
  });

  test('is about whatever the learner types, at the level they choose', async () => {
    await openPageAgain();
    fireEvent.click(button('A2'));
    type(screen.getByRole('textbox', { name: 'Or anything else' }), ' asking the way ');
    fireEvent.click(button('Start'));

    expect(await screen.findByRole('heading', { name: 'asking the way' })).toBeInTheDocument();
    await myTurn();
    expect(requests('reply')[0].setup).toMatchObject({
      level: 'A2',
      scene: expect.stringContaining('"asking the way"'),
    });
  });

  test('tells the partner some words the learner has been reviewing', async () => {
    seedCustom(UID, 'customVocabulary', [
      word('w1', 'ciastko', 'cookie'),
      word('w2', 'herbata', 'tea'),
    ]);
    seedReviewedWord(UID, 'w1');
    await openPageAgain();
    await act(quiesce);
    fireEvent.click(scene());
    await myTurn();
    expect(requests('reply')[0].setup).toMatchObject({ words: ['ciastko'] });
  });

  test('asks for the first line once, even when React renders twice', async () => {
    configure({ reactStrictMode: true });
    onTestFinished(() => configure({ reactStrictMode: false }));
    await startTalking();
    await settle(50);
    expect(requests('reply')).toHaveLength(1);
    expect(conversation().getAllByRole('button', { name: 'Show text' })).toHaveLength(1);
  });

  test('a first line that fails can be asked for again', async () => {
    const { reply } = server;
    server.reply = fail('unavailable');
    await openPageAgain();
    fireEvent.click(scene());
    expect(await screen.findByText(/temporarily unavailable/)).toBeInTheDocument();

    server.reply = reply;
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(button('Show text')).toBeInTheDocument());
    expect(screen.queryByText(/temporarily unavailable/)).toBeNull();
  });

  test('the daily limit says when to come back, and offers no retry', async () => {
    server.reply = fail(
      'resource-exhausted',
      `CONVERSATION_LIMIT_DAILY:${new Date(Date.now() + 36e5).toISOString()}`
    );
    await openPageAgain();
    fireEvent.click(scene());
    expect(await screen.findByText(/You've reached today's limit/)).toBeInTheDocument();
    expect(queryButton('Try again')).toBeNull();
  });

  test('a guest is asked to sign in', async () => {
    const app = await openPage({ account: null });
    expect(scene()).toBeDisabled();
    fireEvent.click(
      within(
        screen.getByText('Sign in to have a conversation.').closest('[role="alert"]')!
      ).getByRole('button', { name: 'Sign in' })
    );
    expect(app.location()).toBe('/login');
  });

  test('waits for a connection', async () => {
    await openPageAgain();
    act(() => {
      network.goOffline();
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText(/Conversations need a connection/)).toBeInTheDocument();
    expect(scene()).toBeDisabled();
  });
});

describe('listening', () => {
  test('the tap that starts a conversation lets its lines play by themselves in Safari', async () => {
    await openPageAgain();
    const load = vi.mocked(HTMLMediaElement.prototype.load).mockClear();
    fireEvent.click(scene());
    // Safari only counts what happens during the tap itself.
    const loadedDuringTap = [...load.mock.contexts];
    await myTurn();
    expect(playCount()).toBe(1);
    expect(loadedDuringTap).toContain(player());
  });

  test("a line's text stays hidden until asked for, then its translation", async () => {
    await startTalking();
    expect(screen.queryByText(hasText(OPENING.polish))).toBeNull();

    fireEvent.click(button('Show text'));
    expect(screen.getByText(hasText(OPENING.polish))).toBeInTheDocument();
    expect(screen.queryByText(OPENING.english)).toBeNull();

    fireEvent.click(button('Show English'));
    expect(screen.getByText(OPENING.english)).toBeInTheDocument();
  });

  test('the end stays in view as the latest line grows, but not as an earlier one does', async () => {
    await startTalking();
    await takeTurn();
    // Scrolling waits for the next frame.
    const aFewFrames = () => settle(60);
    await aFewFrames();
    const scroll = vi.mocked(window.scrollTo).mockClear();
    const [earlier, latest] = conversation().getAllByRole('button', { name: 'Show text' });

    fireEvent.click(earlier);
    await aFewFrames();
    expect(scroll).not.toHaveBeenCalled();

    fireEvent.click(latest);
    await aFewFrames();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  test('a line can be stopped and played again', async () => {
    await startTalking();
    fireEvent.click(button('Stop'));
    fireEvent.click(button('Listen'));
    expect(playCount()).toBe(2);
    await finishClip();
    expect(button('Listen')).toBeInTheDocument();
  });

  test('a line that could not be read aloud shows its text straight away', async () => {
    server.reply = () => ({ ...OPENING, audio: null, ended: false });
    await startTalking();
    expect(screen.getByText(hasText(OPENING.polish))).toBeInTheDocument();
    expect(queryButton('Listen')).toBeNull();
    expect(playCount()).toBe(0);
  });

  test('the speed applies to the line being played, and is remembered', async () => {
    await startTalking();
    expect(player().playbackRate).toBe(1);
    fireEvent.click(button('Speed 1×, change to 0.85×'));
    await waitFor(() => expect(player().playbackRate).toBe(0.85));
    expect(button('Speed 0.85×, change to 0.7×')).toBeInTheDocument();
    await waitFor(() =>
      expect(remote.get(userPath(UID, 'data', 'appSettings'))).toMatchObject({
        conversationSpeed: 0.85,
      })
    );
  });
});

describe('taking turns', () => {
  test('shows what was heard, mistakes and all, then plays the answer', async () => {
    await startTalking();
    await finishClip();

    const heard = lateAnswer();
    const reply = lateAnswer();
    server.transcribe = heard.answer;
    server.reply = reply.answer;
    fireEvent.click(button('Talk'));
    expect(await screen.findByRole('timer')).toHaveTextContent('0:00');
    expect(status()).toBe('Speak now, then tap to send');
    fireEvent.click(button('Send'));

    await waitFor(() => expect(status()).toBe('Writing down what you said…'));
    expect(microphone.isOn()).toBe(false);
    expect(button('Talk')).toHaveAttribute('aria-disabled', 'true');

    await waitFor(() => expect(requests('transcribe')).toHaveLength(1));
    await heard.arrive({ heard: MISTAKE });
    expect(conversation().getByText(MISTAKE)).toBeInTheDocument();
    expect(status()).toBe('Waiting for an answer…');

    await reply.arrive({ ...ANSWER, audio: AUDIO, ended: false });
    expect(status()).toBe('Tap to talk');
    expect(playCount()).toBe(2);
    expect(requests('reply')[1].history).toEqual([
      { role: 'partner', text: OPENING.polish },
      { role: 'learner', text: MISTAKE },
    ]);
  });

  test('talking cuts the partner off, and nothing plays into the microphone', async () => {
    await startTalking();
    expect(button('Stop')).toBeInTheDocument();
    fireEvent.click(button('Talk'));
    await screen.findByRole('button', { name: 'Send' });
    expect(queryButton('Stop')).toBeNull();
    expect(button('Listen')).toBeDisabled();
  });

  test('a cancelled recording is not sent', async () => {
    await startTalking();
    fireEvent.click(button('Talk'));
    await screen.findByRole('button', { name: 'Send' });
    fireEvent.click(button('Cancel'));
    expect(button('Talk')).toBeInTheDocument();
    expect(microphone.isOn()).toBe(false);
    await settle(20);
    expect(requests('transcribe')).toHaveLength(0);
  });

  test('the conversation cannot be finished while a turn would be missing from it', async () => {
    await startTalking();
    server.reply = () => ({ ...ANSWER, audio: AUDIO, ended: true });
    await takeTurn();
    expect(button('Finish')).toBeEnabled();
    expect(button('See the recap')).toBeInTheDocument();
    const cannotFinish = () => {
      expect(button('Finish')).toBeDisabled();
      expect(queryButton('See the recap')).toBeNull();
    };

    const heard = lateAnswer();
    server.transcribe = heard.answer;
    fireEvent.click(button('Talk'));
    cannotFinish();
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
    await waitFor(() => expect(status()).toBe('Writing down what you said…'));
    cannotFinish();

    await waitFor(() => expect(requests('transcribe')).toHaveLength(2));
    await heard.arrive({ heard: 'Do widzenia!' });
    fireEvent.click(button('Finish'));
    await waitFor(() => expect(requests('recap')).toHaveLength(1));
    expect(requests('recap')[0].history).toContainEqual({ role: 'learner', text: 'Do widzenia!' });
  });

  test('silence is not answered', async () => {
    await startTalking();
    server.transcribe = () => ({ heard: '' });
    await speak();
    expect(await screen.findByText(/Nothing was heard/)).toBeInTheDocument();
    expect(requests('reply')).toHaveLength(1);

    server.transcribe = () => ({ heard: MISTAKE });
    await takeTurn();
    expect(conversation().getByText(MISTAKE)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was heard/)).toBeNull();
  });

  test('what was said is kept when it could not be written down', async () => {
    await startTalking();
    const { transcribe } = server;
    server.transcribe = fail('internal');
    await speak();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(requests('transcribe')).toHaveLength(2));

    server.transcribe = transcribe;
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await conversation().findByText(MISTAKE)).toBeInTheDocument();
    const recordings = requests('transcribe').map(({ speech }) => speech);
    expect(recordings).toHaveLength(3);
    expect(new Set(recordings).size).toBe(1);
  });

  test('trying a failed answer again does not write the turn down twice', async () => {
    await startTalking();
    const { reply } = server;
    server.reply = fail('internal');
    await speak();
    const retry = await screen.findByRole('button', { name: 'Try again' });

    server.reply = reply;
    fireEvent.click(retry);
    await myTurn();
    expect(requests('transcribe')).toHaveLength(1);
    expect(conversation().getAllByText(MISTAKE)).toHaveLength(1);
  });

  test.each<[string, RegExp, () => Promise<unknown>]>([
    [
      'nothing was heard',
      /Nothing was heard/,
      () => {
        server.transcribe = () => ({ heard: '' });
        return speak();
      },
    ],
    [
      'it could not be written down',
      /Something went wrong/,
      () => {
        server.transcribe = fail('internal');
        return speak();
      },
    ],
    [
      'the microphone was disconnected',
      /The microphone was disconnected/,
      async () => {
        fireEvent.click(button('Talk'));
        await screen.findByRole('button', { name: 'Send' });
        await act(async () => microphone.unplug());
      },
    ],
  ])('when %s, the turn before it is not up for saying again', async (_case, notice, attempt) => {
    await startTalking();
    await takeTurn();
    expect(button('Say it again')).toBeInTheDocument();

    await attempt();
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(queryButton('Say it again')).toBeNull();
    expect(conversation().getByText(MISTAKE)).toBeInTheDocument();
  });

  test('a very long turn counts down, then sends itself', async () => {
    await startTalking();
    fireEvent.click(button('Talk'));
    const timer = await screen.findByRole('timer');
    const started = Date.now();
    const clock = vi.spyOn(Date, 'now');
    onTestFinished(() => clock.mockRestore());

    clock.mockReturnValue(started + 109_000);
    await waitFor(() => expect(timer).toHaveTextContent('1:49'));
    clock.mockReturnValue(started + 112_000);
    await waitFor(() => expect(timer).toHaveTextContent('Sends in 8 s'));
    clock.mockReturnValue(started + 120_000);
    expect(await conversation().findByText(MISTAKE)).toBeInTheDocument();
  });

  test('a turn can be taken back and said again', async () => {
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Say it again'));
    expect(conversation().queryByText(MISTAKE)).toBeNull();
    expect(queryButton('Say it again')).toBeNull();
    expect(conversation().getAllByRole('button', { name: 'Listen' })).toHaveLength(1);

    server.transcribe = () => ({ heard: 'Poproszę dużą kawę.' });
    await takeTurn();
    expect(requests('reply').at(-1)!.history).toEqual([
      { role: 'partner', text: OPENING.polish },
      { role: 'learner', text: 'Poproszę dużą kawę.' },
    ]);
  });

  test('the answer to a turn that was taken back never shows up', async () => {
    await startTalking();
    const reply = lateAnswer();
    server.reply = reply.answer;
    await speak();
    await waitFor(() => expect(status()).toBe('Waiting for an answer…'));
    fireEvent.click(button('Say it again'));
    expect(status()).toBe('Tap to talk');

    await reply.arrive({ ...ANSWER, audio: AUDIO, ended: false });
    expect(conversation().getAllByRole('button', { name: 'Show text' })).toHaveLength(1);
    expect(playCount()).toBe(1);
  });

  test('a blocked microphone says how to allow it', async () => {
    await startTalking();
    microphone.failure = 'NotAllowedError';
    fireEvent.click(button('Talk'));
    expect(await screen.findByText(/The microphone is blocked/)).toBeInTheDocument();

    microphone.failure = null;
    await takeTurn();
    expect(screen.queryByText(/The microphone is blocked/)).toBeNull();
  });
});

describe('leaving the page', () => {
  const openLibrary = () => fireEvent.click(screen.getByRole('button', { name: 'Home' }));

  test('keeps the conversation, turns the microphone off and plays nothing by itself', async () => {
    const app = await startTalking();
    const reply = lateAnswer();
    server.reply = reply.answer;
    await speak();
    await waitFor(() => expect(status()).toBe('Waiting for an answer…'));

    openLibrary();
    await screen.findByText('Dashboard page');
    expect(app.location()).toBe('/dashboard');
    await reply.arrive({ ...ANSWER, audio: AUDIO, ended: false });
    expect(playCount()).toBe(1);

    fireEvent.click(await screen.findByRole('button', { name: /^Conversation/ }));
    expect(await screen.findByRole('heading', { name: 'At a café' })).toBeInTheDocument();
    expect(conversation().getByText(MISTAKE)).toBeInTheDocument();
    expect(conversation().getAllByRole('button', { name: 'Listen' })).toHaveLength(2);
    expect(playCount()).toBe(1);
  });

  test('while recording turns the microphone off', async () => {
    await startTalking();
    fireEvent.click(button('Talk'));
    await screen.findByRole('button', { name: 'Send' });
    openLibrary();
    await screen.findByText('Dashboard page');
    expect(microphone.isOn()).toBe(false);
  });

  test('another account never sees it, nor does an answer to it reach theirs', async () => {
    await startTalking();
    const reply = lateAnswer();
    server.reply = reply.answer;
    await speak();
    await waitFor(() => expect(status()).toBe('Waiting for an answer…'));

    act(() => accounts.signIn({ uid: 'learner-b' }));
    await waitForReviewData();
    await reply.arrive({ ...ANSWER, audio: AUDIO, ended: false });
    expect(
      await screen.findByRole('heading', { name: 'Conversation', level: 1 })
    ).toBeInTheDocument();
    expect(screen.queryByRole('log')).toBeNull();
    expect(microphone.objectUrls.size).toBe(0);
  });
});

describe('How do I say…?', () => {
  async function ask(english: string) {
    fireEvent.click(button('How do I say…?'));
    const dialog = await findDialog('How do I say…?');
    type(within(dialog).getByRole('textbox'), english);
    await press(within(dialog).getByRole('button', { name: 'Show me' }));
    return dialog;
  }

  const phrase = () => screen.queryByRole('group', { name: 'How to say it' });

  test('gives the Polish to say, which goes once it has been said', async () => {
    await startTalking();
    await ask('Can I pay by card?');
    await waitForDialogsToClose();

    expect(within(phrase()!).getByText(hasText(PHRASE.polish))).toBeInTheDocument();
    expect(within(phrase()!).getByText(PHRASE.english)).toBeInTheDocument();
    expect(playCount()).toBe(2);
    expect(requests('phrase')).toEqual([
      expect.objectContaining({
        english: 'Can I pay by card?',
        history: [{ role: 'partner', text: OPENING.polish }],
      }),
    ]);

    server.transcribe = () => ({ heard: PHRASE.polish });
    await takeTurn();
    expect(phrase()).toBeNull();
    expect(conversation().getByText(PHRASE.polish)).toBeInTheDocument();
  });

  test('can be saved to come back in reviews, or dismissed', async () => {
    await startTalking();
    await ask('Can I pay by card?');
    await waitForDialogsToClose();

    fireEvent.click(within(phrase()!).getByRole('button', { name: 'Save to my sentences' }));
    await within(phrase()!).findByRole('button', { name: 'In your sentences' });
    await waitFor(() =>
      expect(Object.values(serverItems(UID, 'customSentences'))).toEqual([
        expect.objectContaining({ ...PHRASE, level: 'A1', isCustom: true }),
      ])
    );

    fireEvent.click(within(phrase()!).getByRole('button', { name: 'Dismiss' }));
    expect(phrase()).toBeNull();
  });

  test('keeps the question when it fails', async () => {
    await startTalking();
    const { phrase: answer } = server;
    server.phrase = fail('unavailable');
    const dialog = await ask('Can I pay by card?');
    expect(await within(dialog).findByText(/temporarily unavailable/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox')).toHaveValue('Can I pay by card?');

    server.phrase = answer;
    await press(within(dialog).getByRole('button', { name: 'Show me' }));
    await waitForDialogsToClose();
    expect(phrase()).toBeInTheDocument();
  });

  test('drops the answer when cancelled', async () => {
    await startTalking();
    const late = lateAnswer();
    server.phrase = late.answer;
    const dialog = await ask('Can I pay by card?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitForDialogsToClose();
    await late.arrive({ ...PHRASE, audio: AUDIO });
    expect(phrase()).toBeNull();
    expect(playCount()).toBe(1);
  });
});

describe('recap', () => {
  const recapHeading = () => screen.findByRole('heading', { name: 'Your recap' });

  test('says what went well and what to say instead, which can be saved', async () => {
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Finish'));
    await recapHeading();

    expect(screen.getByText(RECAP.wentWell)).toBeInTheDocument();
    expect(screen.queryByText(/only covers the last part/)).toBeNull();
    const correction = screen.getByRole('listitem');
    expect(correction).toHaveTextContent(`You said: ${MISTAKE}`);
    expect(correction).toHaveTextContent(CORRECTION.why);
    expect(within(correction).getByText(hasText(CORRECTION.polish))).toBeInTheDocument();
    expect(requests('recap')[0].history).toEqual([
      { role: 'partner', text: OPENING.polish },
      { role: 'learner', text: MISTAKE },
      { role: 'partner', text: ANSWER.polish },
    ]);

    // The whole conversation can be read back, English included.
    expect(screen.getByText(hasText(OPENING.polish))).toBeInTheDocument();
    expect(screen.getByText(OPENING.english)).toBeInTheDocument();

    fireEvent.click(within(correction).getByRole('button', { name: 'Save to my sentences' }));
    await waitFor(() =>
      expect(Object.values(serverItems(UID, 'customSentences'))).toEqual([
        expect.objectContaining({
          polish: CORRECTION.polish,
          english: CORRECTION.english,
          level: 'A1',
        }),
      ])
    );
  });

  test('a correction can be edited before it is saved', async () => {
    await openPageAgain();
    fireEvent.click(button('A2'));
    fireEvent.click(scene());
    await myTurn();
    await takeTurn();
    fireEvent.click(button('Finish'));
    await recapHeading();

    fireEvent.click(button('Edit first'));
    const dialog = await findDialog('Add Sentence');
    const polish = within(dialog).getByRole('textbox', { name: /Polish/ });
    expect(polish).toHaveValue(CORRECTION.polish);
    expect(within(dialog).getByRole('textbox', { name: /English/ })).toHaveValue(
      CORRECTION.english
    );
    type(polish, 'Poproszę dużą kawę z mlekiem.');
    await press(within(dialog).getByRole('button', { name: 'Add Sentence' }));
    await waitForDialogsToClose();

    // The correction counts as saved, although its own wording isn't.
    expect(button('In your sentences')).toBeInTheDocument();
    expect(queryButton('Edit first')).toBeNull();
    await waitFor(() =>
      expect(Object.values(serverItems(UID, 'customSentences'))).toEqual([
        expect.objectContaining({
          polish: 'Poproszę dużą kawę z mlekiem.',
          english: CORRECTION.english,
          level: 'A2',
        }),
      ])
    );
  });

  test('knows a sentence the learner already has', async () => {
    seedCustom(UID, 'customSentences', [
      sentence('s1', CORRECTION.polish, 'A large coffee, please.'),
    ]);
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Finish'));
    fireEvent.click(await screen.findByRole('button', { name: 'In your sentences' }));
    await settle(20);
    expect(Object.keys(serverItems(UID, 'customSentences'))).toEqual(['s1']);
  });

  test('says so when there is nothing to correct', async () => {
    server.recap = () => ({ wentWell: 'All of it.', corrections: [] });
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Finish'));
    expect(
      await screen.findByText(/nothing a Polish speaker would say differently/)
    ).toBeInTheDocument();
  });

  test('says so when the conversation was too long to look at as a whole', async () => {
    server.transcribe = () => ({ heard: 'tak '.repeat(450).trim() });
    await startTalking();
    for (let turn = 0; turn < 4; turn++) await takeTurn();
    fireEvent.click(button('Finish'));
    await recapHeading();
    expect(screen.getByText(/only covers the last part/)).toBeInTheDocument();
  });

  test('is offered once both have said goodbye', async () => {
    await startTalking();
    server.reply = () => ({ ...ANSWER, audio: AUDIO, ended: true });
    await takeTurn();
    fireEvent.click(button('See the recap'));
    await recapHeading();
  });

  test('a failed recap can be tried again, or the conversation gone on with', async () => {
    const { recap } = server;
    server.recap = fail('unavailable');
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Finish'));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the conversation' }));
    expect(conversation().getByText(MISTAKE)).toBeInTheDocument();
    await myTurn();

    fireEvent.click(button('Finish'));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    server.recap = recap;
    fireEvent.click(retry);
    await recapHeading();
  });

  test('finishing before an answer arrives does not lose it when going back', async () => {
    await startTalking();
    const { reply } = server;
    const late = lateAnswer();
    server.reply = late.answer;
    server.recap = fail('unavailable');
    await speak();
    await waitFor(() => expect(status()).toBe('Waiting for an answer…'));
    fireEvent.click(button('Finish'));
    const back = await screen.findByRole('button', { name: 'Back to the conversation' });
    await late.arrive({ ...ANSWER, audio: AUDIO, ended: false });

    server.reply = reply;
    fireEvent.click(back);
    await myTurn();
    expect(conversation().getAllByRole('button', { name: 'Show text' })).toHaveLength(2);
  });

  test('leaving before saying anything asks for nothing', async () => {
    await startTalking();
    fireEvent.click(button('Leave'));
    expect(scene()).toBeInTheDocument();
    await settle(20);
    expect(requests('recap')).toHaveLength(0);
    expect(microphone.objectUrls.size).toBe(0);
  });

  test('the same situation starts afresh, or another can be chosen', async () => {
    await startTalking();
    await takeTurn();
    fireEvent.click(button('Finish'));
    await recapHeading();
    fireEvent.click(button('Same situation again'));
    await myTurn();
    expect(conversation().queryByText(MISTAKE)).toBeNull();
    expect(requests('reply').at(-1)!.history).toEqual([]);

    await takeTurn();
    fireEvent.click(button('Finish'));
    await recapHeading();
    fireEvent.click(button('New conversation'));
    expect(scene()).toBeInTheDocument();
  });
});
