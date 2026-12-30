/** What the app sends to the `conversation` function, and what it makes of the answers. */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  MAX_SCENE_LENGTH,
  recentHistory,
  requestRecap,
  requestReply,
  transcribe,
} from '../../src/lib/conversation';
import {
  CONVERSATION_SCENES,
  MAX_TOPIC_LENGTH,
  situationFor,
} from '../../src/data/conversationScenes';
import type { ConversationLine, ConversationSetup } from '../../src/types/conversation';
import { parseConversationRequest } from '../../functions/src/shared/conversation';
import { callables } from '../ui/content/support/functions';
import { microphone } from '../helpers/microphone';

vi.mock('firebase/functions', () => import('../ui/content/support/functions'));

beforeEach(() => {
  callables.reset();
  microphone.install();
});

const partner = (polish: string): ConversationLine => ({
  role: 'partner',
  polish,
  english: 'translation',
  audioUrl: null,
});
const learner = (text: string): ConversationLine => ({ role: 'learner', text });

/** `turns` answers to an opening line, with every line `length` characters long. */
function conversation(turns: number, length = 10): ConversationLine[] {
  const text = 'a'.repeat(length);
  return [partner(text), ...Array.from({ length: turns }, () => [learner(text), partner(text)])]
    .flat()
    .slice(0, -1);
}

const setup: ConversationSetup = {
  scene: CONVERSATION_SCENES[0].scene,
  partner: 'woman',
  level: 'A1',
  forms: 'feminine',
  words: ['kawa'],
};

/** Runs a request through the server's own checks. */
const accept = (fields: object) => parseConversationRequest({ setup, ...fields });

describe('how much of a long conversation is sent', () => {
  test('a short one is sent whole, in Polish, as it was said', () => {
    expect(recentHistory([partner('Co podać?'), learner('Poproszę duży kawa.')])).toEqual([
      { role: 'partner', text: 'Co podać?' },
      { role: 'learner', text: 'Poproszę duży kawa.' },
    ]);
  });

  test('a long one is cut to its latest lines, which the server takes', () => {
    const lines = conversation(50);
    const history = recentHistory(lines);
    expect(history).toHaveLength(60);
    expect(history.at(-1)).toEqual({ role: 'learner', text: 'a'.repeat(10) });
    expect(() => accept({ action: 'reply', history })).not.toThrow();
    expect(() =>
      accept({ action: 'reply', history: [{ role: 'partner', text: 'a' }, ...history] })
    ).toThrow('History is too long.');
  });

  test('a wordy one is cut to the length the server takes', () => {
    const history = recentHistory(conversation(10, 2_000));
    expect(history).toHaveLength(3);
    expect(() => accept({ action: 'recap', history })).not.toThrow();
    expect(() =>
      accept({ action: 'recap', history: [{ role: 'partner', text: 'a' }, ...history] })
    ).toThrow('History is too long.');
  });
});

describe('situations', () => {
  test('are within what the server takes', () => {
    for (const { scene, partner } of CONVERSATION_SCENES) {
      expect(scene.length).toBeLessThanOrEqual(MAX_SCENE_LENGTH);
      expect(() =>
        accept({ action: 'reply', history: [], setup: { ...setup, scene, partner } })
      ).not.toThrow();
    }
  });

  test('so is the longest topic a learner can type', () => {
    const { scene, partner } = situationFor('a'.repeat(MAX_TOPIC_LENGTH));
    expect(() =>
      accept({ action: 'reply', history: [], setup: { ...setup, scene, partner } })
    ).not.toThrow();
  });
});

describe('speech', () => {
  test('is sent as the server takes it', async () => {
    callables.set('conversation', () => ({ heard: 'Dzień dobry.' }));
    microphone.records(3);
    expect(await transcribe(new Blob(['recording']))).toBe('Dzień dobry.');

    const [request] = callables.callsTo('conversation');
    expect(parseConversationRequest(request)).toMatchObject({ action: 'transcribe' });
    const { speech } = parseConversationRequest(request) as { speech: Buffer };
    expect(speech.length / 2 / 16_000).toBe(3);
  });

  test('at its longest is still taken', async () => {
    callables.set('conversation', () => ({ heard: 'Dzień dobry.' }));
    microphone.records(500);
    await transcribe(new Blob(['recording']));
    expect(() => parseConversationRequest(callables.callsTo('conversation')[0])).not.toThrow();
  });

  test('too short to hold a word is not sent', async () => {
    microphone.records(0.1);
    expect(await transcribe(new Blob(['recording']))).toBe('');
    expect(callables.calls).toHaveLength(0);
  });

  test('the browser cannot read has to be said again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    microphone.channels = null;
    await expect(transcribe(new Blob(['recording']))).rejects.toMatchObject({
      message: "That recording couldn't be read. Please say it again.",
      canRetry: false,
    });
    expect(callables.calls).toHaveLength(0);
  });
});

describe('errors', () => {
  const failWith = (error: object) =>
    callables.set('conversation', () => {
      throw Object.assign(new Error(), error);
    });

  // Midnight UTC is 8 p.m. in Toronto, where the tests run.
  test.each([
    ['talking', requestReply, /today's limit\. You can go on talking after 8:00/],
    ['recaps', requestRecap, /today's limit for recaps\. You can have another after 8:00/],
  ])("the daily limit for %s says when there's more", async (_what, request, message) => {
    failWith({
      code: 'functions/resource-exhausted',
      message: 'CONVERSATION_LIMIT_DAILY:2026-03-11T00:00:00.000Z',
    });
    await expect(request(setup, [])).rejects.toMatchObject({
      message: expect.stringMatching(message),
      canRetry: false,
    });
  });

  test.each([
    ['functions/unavailable', /temporarily unavailable/],
    ['functions/unauthenticated', /Reload the page/],
    ['functions/internal', /Something went wrong/],
  ])('%s can be tried again', async (code, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failWith({ code, message: 'server detail' });
    await expect(requestReply(setup, [])).rejects.toMatchObject({
      message: expect.stringMatching(message),
      canRetry: true,
    });
  });

  test('being offline is named as the reason', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    failWith({ code: 'functions/internal', message: 'internal' });
    await expect(requestReply(setup, [])).rejects.toMatchObject({
      message: expect.stringMatching(/offline/),
      canRetry: true,
    });
  });
});
