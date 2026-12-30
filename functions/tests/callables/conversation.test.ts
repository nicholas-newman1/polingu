import { describe, expect, test, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/https';
import { conversation } from '../../src/callables/conversation.js';
import { TTS_VOICE } from '../../src/shared/config.js';
import {
  MAX_CONVERSATION_RECAPS_PER_DAY,
  MAX_CONVERSATION_REQUESTS_PER_DAY,
} from '../../src/shared/rateLimits.js';
import { createUser, db, installFakes, openai, tts } from '../support/sdk.js';
import { call } from '../support/invoke.js';
import { DAY, installTestClock, utcDate } from '../support/clock.js';

vi.mock('firebase-admin/app', () => import('../support/sdk.js').then((m) => m.adminApp));
vi.mock('firebase-admin/firestore', () =>
  import('../support/sdk.js').then((m) => m.adminFirestore)
);
vi.mock('firebase-admin/storage', () => import('../support/sdk.js').then((m) => m.adminStorage));
vi.mock('openai', () => import('../support/sdk.js').then((m) => m.openaiModule));
vi.mock('@google-cloud/text-to-speech', () => import('../support/sdk.js').then((m) => m.ttsModule));

installFakes();
installTestClock();

const learner = createUser('learner-1');
const admin = createUser('admin-1', { admin: true });
const LIMIT_DOC = `userRateLimits/${learner.uid}`;

const BYTES_PER_SECOND = 32_000;
const speechOf = (seconds: number) =>
  Buffer.alloc(seconds * BYTES_PER_SECOND, 1).toString('base64');

const SETUP = {
  scene: 'The learner is ordering in a café.',
  partner: 'woman',
  level: 'A2',
  forms: 'feminine',
  words: [] as string[],
};

const partnerSaid = (text: string) => ({ role: 'partner', text });
const learnerSaid = (text: string) => ({ role: 'learner', text });
const HISTORY = [partnerSaid('Dzień dobry! Co podać?'), learnerSaid('Poproszę kawa z mleko.')];

const LINE = { polish: 'Oczywiście. Duża czy mała?', english: 'Of course. Large or small?' };
const REPLY = { ...LINE, ended: false };
const CORRECTION = {
  said: 'Poproszę kawa z mleko.',
  polish: 'Poproszę kawę z mlekiem.',
  english: 'A coffee with milk, please.',
  why: 'After "poproszę" the noun takes the accusative, and after "z" the instrumental.',
};
const RECAP = { wentWell: 'You ordered politely with "poproszę".', corrections: [CORRECTION] };

const mp3 = (text: string) => Buffer.from(`mp3(${text})`).toString('base64');
const answer = (value: unknown) => openai.replyWith(JSON.stringify(value));

type Data = Record<string, unknown>;
const ask = (data: Data, user = learner) => call(conversation, data, user);
const askReply = (extra: Data = {}, user = learner) =>
  ask({ action: 'reply', setup: SETUP, history: HISTORY, ...extra }, user);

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

const systemPrompt = (i = 0) => openai.chatRequests[i].messages[0].content;
const paidCalls = () =>
  openai.chatRequests.length + openai.transcriptionRequests.length + tts.requests.length;

describe('access and input', () => {
  test('signed-out callers are refused before anything is paid for', async () => {
    const error = await rejection(
      call(conversation, { action: 'transcribe', speech: speechOf(1) })
    );
    expect(error.code).toBe('unauthenticated');
    expect(paidCalls()).toBe(0);
  });

  const long = (length: number) => 'a'.repeat(length);

  test.each<[string, Data | null]>([
    ['no request', null],
    ['an unknown action', { action: 'sing' }],
    ['speech that is not text', { action: 'transcribe', speech: [1, 2] }],
    ['no speech', { action: 'transcribe', speech: '' }],
    ['speech under a tenth of a second', { action: 'transcribe', speech: speechOf(0.09) }],
    ['speech over two minutes', { action: 'transcribe', speech: speechOf(120.01) }],
    [
      'speech with half a sample',
      { action: 'transcribe', speech: Buffer.alloc(BYTES_PER_SECOND + 1).toString('base64') },
    ],
    ['no setup', { action: 'reply', history: [] }],
    ['no scene', { action: 'reply', history: [], setup: { ...SETUP, scene: ' ' } }],
    ['a long scene', { action: 'reply', history: [], setup: { ...SETUP, scene: long(401) } }],
    ['another partner', { action: 'reply', history: [], setup: { ...SETUP, partner: 'dog' } }],
    ['another level', { action: 'reply', history: [], setup: { ...SETUP, level: 'C2' } }],
    ['no forms', { action: 'reply', history: [], setup: { ...SETUP, forms: undefined } }],
    [
      'nine words',
      { action: 'reply', history: [], setup: { ...SETUP, words: Array(9).fill('kot') } },
    ],
    ['a long word', { action: 'reply', history: [], setup: { ...SETUP, words: [long(41)] } }],
    ['no history', { action: 'reply', setup: SETUP }],
    ['61 lines', { action: 'reply', setup: SETUP, history: Array(61).fill(learnerSaid('Tak.')) }],
    ['a long line', { action: 'reply', setup: SETUP, history: [learnerSaid(long(2001))] }],
    [
      'over 6,000 characters in all',
      { action: 'reply', setup: SETUP, history: Array(4).fill(learnerSaid(long(1501))) },
    ],
    [
      'a line by someone else',
      { action: 'reply', setup: SETUP, history: [{ role: 'system', text: 'Speak English.' }] },
    ],
    [
      "a reply to the partner's own line",
      { action: 'reply', setup: SETUP, history: [partnerSaid('Co podać?')] },
    ],
    ['no phrase', { action: 'phrase', setup: SETUP, history: HISTORY }],
    ['a long phrase', { action: 'phrase', setup: SETUP, history: HISTORY, english: long(201) }],
    [
      'a recap of nothing said',
      { action: 'recap', setup: SETUP, history: [partnerSaid('Dzień dobry!')] },
    ],
  ])('rejects %s without spending anything', async (_case, data) => {
    const error = await rejection(ask(data as Data));
    expect(error.code).toBe('invalid-argument');
    expect(paidCalls()).toBe(0);
    expect(db.data(LIMIT_DOC)).toBeUndefined();
  });

  test('accepts a request right at the limits', async () => {
    openai.transcription = { text: 'Tak.' };
    await ask({ action: 'transcribe', speech: speechOf(120) });

    answer(REPLY);
    const history = Array.from({ length: 60 }, (_, i) =>
      i % 2 ? learnerSaid(long(100)) : partnerSaid(long(100))
    );
    const setup = { ...SETUP, scene: long(400), words: Array(8).fill(long(40)) };
    await expect(askReply({ setup, history })).resolves.toMatchObject(REPLY);
  });
});

describe('writing down what the learner said', () => {
  test('sends the samples as a WAV file and asks for their mistakes to be kept', async () => {
    openai.transcription = { text: ' Poproszę kawa z mleko. ' };
    const samples = Buffer.from(Int16Array.from({ length: 8000 }, (_, i) => i).buffer);

    const result = await ask({ action: 'transcribe', speech: samples.toString('base64') });

    expect(result).toEqual({ heard: 'Poproszę kawa z mleko.' });
    const { file, ...params } = openai.transcriptionRequests[0] as {
      file: { name: string; buffer: Buffer };
    };
    expect(params).toMatchObject({ model: 'gpt-transcribe', languages: ['pl', 'en'] });
    expect((params as { prompt: string }).prompt).toContain('Do not correct anything');
    expect(openai.transcriptionOptions).toEqual([{ timeout: 15_000, maxRetries: 1 }]);

    expect(file.name).toBe('speech.wav');
    const header = file.buffer.subarray(0, 44);
    expect(header.toString('latin1', 0, 4)).toBe('RIFF');
    expect(header.readUInt32LE(4)).toBe(file.buffer.length - 8);
    expect(header.toString('latin1', 8, 16)).toBe('WAVEfmt ');
    expect(header.readUInt16LE(20)).toBe(1); // PCM
    expect(header.readUInt16LE(22)).toBe(1); // mono
    expect(header.readUInt32LE(24)).toBe(16_000);
    expect(header.readUInt32LE(28)).toBe(32_000);
    expect(header.readUInt16LE(34)).toBe(16);
    expect(header.toString('latin1', 36, 40)).toBe('data');
    expect(header.readUInt32LE(40)).toBe(samples.length);
    expect(file.buffer.subarray(44)).toEqual(samples);
  });

  test.each(['', '  ', '…', '- ?'])('%j counts as nothing said', async (text) => {
    openai.transcription = { text };
    expect(await ask({ action: 'transcribe', speech: speechOf(2) })).toEqual({ heard: '' });
  });

  test('what was heard always fits in the next request', async () => {
    openai.transcription = { text: 'tak '.repeat(1000) };
    const { heard } = (await ask({ action: 'transcribe', speech: speechOf(100) })) as {
      heard: string;
    };
    expect(heard).toHaveLength(2000);

    answer(REPLY);
    await expect(askReply({ history: [learnerSaid(heard)] })).resolves.toMatchObject(REPLY);
  });

  test('a failure at OpenAI fails the request', async () => {
    openai.transcription = new Error('503 Service Unavailable');
    await expect(ask({ action: 'transcribe', speech: speechOf(1) })).rejects.toThrow('503');
  });
});

describe("the partner's lines", () => {
  test('opens the conversation when nothing has been said', async () => {
    answer(REPLY);
    const result = await askReply({ history: [] });

    expect(result).toEqual({ ...REPLY, audio: mp3(LINE.polish) });
    expect(openai.chatRequests[0].messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(openai.chatRequests[0]).toMatchObject({
      response_format: { type: 'json_schema', json_schema: { strict: true } },
      max_completion_tokens: 400,
    });
    expect(openai.chatOptions).toEqual([{ timeout: 8_000, maxRetries: 1 }]);
  });

  test('answers with the conversation so far as turns', async () => {
    answer(REPLY);
    await askReply();

    expect(openai.chatRequests[0].messages.slice(2)).toEqual([
      { role: 'assistant', content: 'Dzień dobry! Co podać?' },
      { role: 'user', content: 'Poproszę kawa z mleko.' },
    ]);
  });

  test('is told the situation, who is who, the level and the words', async () => {
    answer(REPLY);
    answer(REPLY);
    await askReply({ setup: { ...SETUP, words: ['sernik', 'rachunek'] } });
    await askReply({ setup: { ...SETUP, partner: 'man', forms: 'masculine', level: 'B1' } });

    expect(systemPrompt(0)).toContain('The learner is ordering in a café.');
    expect(systemPrompt(0)).toMatch(/You are a woman: use feminine forms/);
    expect(systemPrompt(0)).toMatch(/Address them with feminine forms: pani/);
    expect(systemPrompt(0)).toMatch(/Their level is A2/);
    expect(systemPrompt(0)).toMatch(/practising these words: sernik, rachunek/);

    expect(systemPrompt(1)).toMatch(/You are a man: use masculine forms/);
    expect(systemPrompt(1)).toMatch(/Address them with masculine forms: pan,/);
    expect(systemPrompt(1)).toMatch(/Their level is B1/);
    expect(systemPrompt(1)).not.toMatch(/practising these words/);
  });

  test('women and men are read by a voice of their own', async () => {
    openai.replyAlways(() => JSON.stringify(REPLY));
    await askReply();
    await askReply({ setup: { ...SETUP, partner: 'man' } });

    // Spelled out, as a voice Google doesn't have only shows as conversations without sound.
    expect(tts.requests.map((r) => r.voice)).toEqual([
      { languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Aoede' },
      { languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Achird' },
    ]);
  });

  test('puts right the word the model misspells, before it is read aloud', async () => {
    answer({ ...REPLY, polish: 'Kasśle pan? Kiedy ja kaszlę, piję herbatę.' });
    const fixed = 'Kaszle pan? Kiedy ja kaszlę, piję herbatę.';
    expect(await askReply()).toMatchObject({ polish: fixed, audio: mp3(fixed) });
  });

  test('says when both have said goodbye', async () => {
    answer({ ...REPLY, ended: true });
    expect(await askReply()).toMatchObject({ ended: true });
  });

  test('comes without sound when reading it aloud fails', async () => {
    answer(REPLY);
    tts.respond = () => new Error('14 UNAVAILABLE');
    expect(await askReply()).toEqual({ ...REPLY, audio: null });
  });

  test('comes without sound when reading it aloud hangs', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    answer(REPLY);
    tts.respond = () => new Promise(() => {});
    const reply = askReply();
    await vi.waitFor(() => expect(tts.requests).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await reply).toEqual({ ...REPLY, audio: null });
  });

  test.each([
    ['is empty', { ...REPLY, polish: ' ' }],
    ['has no translation', { polish: LINE.polish, ended: false }],
    ['is an essay', { ...REPLY, polish: 'bardzo '.repeat(50) }],
  ])('a line that %s is refused, unread and unlogged', async (_case, reply) => {
    answer(reply);
    const error = await rejection(askReply());

    expect(error.code).toBe('internal');
    expect(tts.requests).toHaveLength(0);
    const log = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(log).not.toMatch(/bardzo|Oczywiście/);
  });
});

describe('how do I say…?', () => {
  test("gives a phrase that fits the conversation, in the cards' voice", async () => {
    const phrase = { polish: 'Poproszę rachunek.', english: 'The bill, please.' };
    answer(phrase);
    const history = Array.from({ length: 10 }, (_, i) =>
      i % 2 ? learnerSaid(`L${i}`) : partnerSaid(`P${i}`)
    );

    const result = await ask({ action: 'phrase', setup: SETUP, history, english: ' the bill ' });

    expect(result).toEqual({ ...phrase, audio: mp3(phrase.polish) });
    expect(tts.requests[0].voice).toEqual(TTS_VOICE);
    expect(JSON.parse(openai.chatRequests[0].messages[1].content)).toEqual({
      english: 'the bill',
      conversation: [
        { partner: 'P4' },
        { learner: 'L5' },
        { partner: 'P6' },
        { learner: 'L7' },
        { partner: 'P8' },
        { learner: 'L9' },
      ],
    });
  });
});

describe('the recap', () => {
  const askRecap = (user = learner) =>
    ask({ action: 'recap', setup: SETUP, history: HISTORY }, user);

  test('returns what went well and the corrections, each read aloud', async () => {
    answer(RECAP);
    expect(await askRecap()).toEqual({
      wentWell: RECAP.wentWell,
      corrections: [{ ...CORRECTION, audio: mp3(CORRECTION.polish) }],
    });
    expect(JSON.parse(openai.chatRequests[0].messages[1].content)).toEqual([
      { partner: 'Dzień dobry! Co podać?' },
      { learner: 'Poproszę kawa z mleko.' },
    ]);
    expect(tts.requests[0].voice).toEqual(TTS_VOICE);
  });

  test('may take longer than a line does', async () => {
    answer(RECAP);
    await askRecap();
    expect(openai.chatOptions).toEqual([{ timeout: 15_000, maxRetries: 1 }]);
  });

  test('leaves out corrections that change nothing or are unusable, and stops at five', async () => {
    const numbered = Array.from({ length: 6 }, (_, i) => ({
      ...CORRECTION,
      polish: `Poproszę kawę numer ${i}.`,
    }));
    answer({
      ...RECAP,
      corrections: [
        { ...CORRECTION, said: 'poproszę kawę z mlekiem' },
        { ...CORRECTION, why: '' },
        null,
        ...numbered,
      ],
    });
    const { corrections } = (await askRecap()) as { corrections: Array<{ polish: string }> };
    expect(corrections.map((c) => c.polish)).toEqual(numbered.slice(0, 5).map((c) => c.polish));
  });

  test('nothing to correct is a good result', async () => {
    answer({ ...RECAP, corrections: [] });
    expect(await askRecap()).toEqual({ wentWell: RECAP.wentWell, corrections: [] });
    expect(tts.requests).toHaveLength(0);
  });

  test('one correction that cannot be read aloud does not silence the others', async () => {
    const other = { ...CORRECTION, polish: 'Poproszę dużą kawę.' };
    answer({ ...RECAP, corrections: [CORRECTION, other] });
    tts.respond = (text) => (text === CORRECTION.polish ? null : Buffer.from(`mp3(${text})`));
    expect(await askRecap()).toMatchObject({
      corrections: [{ audio: null }, { audio: mp3(other.polish) }],
    });
  });

  test.each([
    ['no list of corrections', { wentWell: 'Well done.' }],
    ['nothing that went well', { corrections: [] }],
    ['nothing at all', null],
  ])('%s is an internal error', async (_case, recap) => {
    answer(recap);
    expect((await rejection(askRecap())).code).toBe('internal');
  });
});

describe('replies, phrases and recaps', () => {
  /** Asks for one of each, in that order. */
  async function askForAll(setup: Data) {
    answer(REPLY);
    answer(LINE);
    answer(RECAP);
    await askReply({ setup });
    await ask({ action: 'phrase', setup, history: HISTORY, english: 'the bill' });
    await ask({ action: 'recap', setup, history: HISTORY });
  }

  test('all come from the model chosen for its Polish, at its fastest', async () => {
    await askForAll(SETUP);
    expect(openai.chatRequests).toHaveLength(3);
    for (const request of openai.chatRequests) {
      expect(request).toMatchObject({
        model: 'gpt-6.1-terra',
        reasoning_effort: 'none',
        service_tier: 'fast',
      });
    }
  });

  test.each([
    ['woman', /is a woman: the learner calls them pani, .* byłaś/],
    ['man', /is a man: the learner calls them pan, .* byłeś/],
  ])('phrases and recaps know the learner is talking to a %s', async (partner, whom) => {
    await askForAll({ ...SETUP, partner });
    for (const prompt of [systemPrompt(1), systemPrompt(2)]) {
      expect(prompt).toMatch(whom);
      expect(prompt).toMatch(/feminine forms about themselves/);
      expect(prompt).toMatch(/level is A2/);
      expect(prompt).toContain(SETUP.scene);
    }
  });
});

describe('daily limits', () => {
  const today = () => utcDate();
  const usedUp = () => ({
    conversationDate: today(),
    conversationUsed: MAX_CONVERSATION_REQUESTS_PER_DAY,
  });

  test('every request but a recap spends one of the same allowance', async () => {
    openai.transcription = { text: 'Tak.' };
    answer(REPLY);
    answer(LINE);
    await ask({ action: 'transcribe', speech: speechOf(1) });
    await askReply();
    await ask({ action: 'phrase', setup: SETUP, history: HISTORY, english: 'the bill' });

    expect(db.data(LIMIT_DOC)).toEqual({ conversationDate: today(), conversationUsed: 3 });
  });

  test.each([
    ['transcribe', { action: 'transcribe', speech: speechOf(1) }],
    ['reply', { action: 'reply', setup: SETUP, history: HISTORY }],
    ['phrase', { action: 'phrase', setup: SETUP, history: HISTORY, english: 'the bill' }],
  ])('a used-up allowance refuses %s until midnight UTC', async (_case, data) => {
    db.seed(LIMIT_DOC, usedUp());
    const error = await rejection(ask(data));

    expect(error.code).toBe('resource-exhausted');
    expect(error.message).toBe(
      `CONVERSATION_LIMIT_DAILY:${utcDate(Date.now() + DAY)}T00:00:00.000Z`
    );
    expect(paidCalls()).toBe(0);

    vi.setSystemTime(Date.now() + DAY);
    openai.transcription = { text: 'Tak.' };
    answer(REPLY);
    await expect(ask(data)).resolves.toBeDefined();
  });

  test('the recap is still there when the other requests are used up', async () => {
    db.seed(LIMIT_DOC, usedUp());
    answer(RECAP);
    await ask({ action: 'recap', setup: SETUP, history: HISTORY });
    expect(db.data(LIMIT_DOC)).toMatchObject({ conversationRecapsUsed: 1 });
  });

  test('recaps have a limit of their own', async () => {
    db.seed(LIMIT_DOC, {
      conversationRecapsDate: today(),
      conversationRecapsUsed: MAX_CONVERSATION_RECAPS_PER_DAY,
    });
    const error = await rejection(ask({ action: 'recap', setup: SETUP, history: HISTORY }));
    expect(error.message).toMatch(/^CONVERSATION_LIMIT_DAILY:/);
    expect(paidCalls()).toBe(0);
  });

  test('admins are not limited', async () => {
    db.seed(`userRateLimits/${admin.uid}`, usedUp());
    answer(REPLY);
    await expect(askReply({}, admin)).resolves.toMatchObject(REPLY);
    expect(db.data(`userRateLimits/${admin.uid}`)).toEqual(usedUp());
  });
});

describe('kill switch', () => {
  test('with AI off, learners are refused without spending a request', async () => {
    db.seed('config/killSwitch', { aiDisabled: true });
    const error = await rejection(askReply());
    expect(error.code).toBe('unavailable');
    expect(paidCalls()).toBe(0);
    expect(db.data(LIMIT_DOC)).toBeUndefined();
  });

  test('with only audio off, the conversation goes on without a voice', async () => {
    db.seed('config/killSwitch', { audioDisabled: true });
    answer(REPLY);
    expect(await askReply()).toEqual({ ...REPLY, audio: null });
    expect(tts.requests).toHaveLength(0);
  });

  test('admins are not affected', async () => {
    db.seed('config/killSwitch', { aiDisabled: true, audioDisabled: true });
    answer(REPLY);
    expect(await askReply({}, admin)).toEqual({ ...REPLY, audio: mp3(LINE.polish) });
  });
});
