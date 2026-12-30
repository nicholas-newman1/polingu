import { onCall, HttpsError } from 'firebase-functions/https';
import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions' with {
  'resolution-mode': 'import',
};
import { openaiApiKey } from '../shared/secrets.js';
import { createConfiguredOpenAI } from '../shared/openai.js';
import { requestJsonCompletion } from '../shared/openaiJson.js';
import { assertNotKilled, isKilled } from '../shared/killSwitch.js';
import {
  getNextMidnightUTC,
  MAX_CONVERSATION_RECAPS_PER_DAY,
  MAX_CONVERSATION_REQUESTS_PER_DAY,
  reserveDailyAllowance,
} from '../shared/rateLimits.js';
import {
  parseConversationRequest,
  type ConversationRequest,
  type Partner,
} from '../shared/conversation.js';
import {
  phraseRequest,
  recapRequest,
  replyRequest,
  toPartnerReply,
  toRecap,
  toSpokenLine,
  type Correction,
  type PartnerReply,
  type SpokenLine,
} from '../shared/conversationPrompts.js';
import { speak, transcribeLearner } from '../shared/speech.js';

/** A line read aloud: an MP3 in base64, or null when there is only the text. */
type Voiced<T> = T & { audio: string | null };

type ConversationResponse =
  | { heard: string }
  | Voiced<PartnerReply>
  | Voiced<SpokenLine>
  | { wentWell: string; corrections: Voiced<Correction>[] };

/** A request that hangs is worth one more try, but someone is waiting to speak. */
const CHAT_OPTIONS = { timeout: 8_000, maxRetries: 1 };
/** A recap is several times as long as a line, and the learner has finished talking. */
const RECAP_OPTIONS = { timeout: 15_000, maxRetries: 1 };

async function ask<T>(
  params: ChatCompletionCreateParamsNonStreaming,
  options: { timeout: number; maxRetries: number },
  toAnswer: (parsed: unknown) => T
): Promise<T> {
  let answer: T | undefined;
  await requestJsonCompletion<unknown>(
    await createConfiguredOpenAI(),
    params,
    (parsed) => {
      answer = toAnswer(parsed);
    },
    { request: options, personal: true }
  );
  return answer!;
}

async function answerRequest(
  request: ConversationRequest,
  readAloud: (polish: string, partner?: Partner) => Promise<string | null>
): Promise<ConversationResponse> {
  switch (request.action) {
    case 'transcribe':
      return { heard: await transcribeLearner(await createConfiguredOpenAI(), request.speech) };

    case 'reply': {
      const { setup, history } = request;
      const reply = await ask(replyRequest(setup, history), CHAT_OPTIONS, toPartnerReply);
      return { ...reply, audio: await readAloud(reply.polish, setup.partner) };
    }

    case 'phrase': {
      const { setup, history, english } = request;
      const phrase = await ask(phraseRequest(setup, history, english), CHAT_OPTIONS, toSpokenLine);
      return { ...phrase, audio: await readAloud(phrase.polish) };
    }

    case 'recap': {
      const { setup, history } = request;
      const { wentWell, corrections } = await ask(
        recapRequest(setup, history),
        RECAP_OPTIONS,
        toRecap
      );
      const audio = await Promise.all(corrections.map(({ polish }) => readAloud(polish)));
      return {
        wentWell,
        corrections: corrections.map((correction, i) => ({ ...correction, audio: audio[i] })),
      };
    }
  }
}

async function reserveRequest(userId: string, action: ConversationRequest['action']) {
  const allowed =
    action === 'recap'
      ? await reserveDailyAllowance(userId, 'conversationRecaps', MAX_CONVERSATION_RECAPS_PER_DAY)
      : await reserveDailyAllowance(userId, 'conversation', MAX_CONVERSATION_REQUESTS_PER_DAY);
  if (!allowed) {
    throw new HttpsError('resource-exhausted', `CONVERSATION_LIMIT_DAILY:${getNextMidnightUTC()}`);
  }
}

/**
 * A spoken conversation in Polish: writes down what the learner says, answers as the person
 * they are talking to, helps with a phrase, and looks back at the end. One function for all
 * four, so that a conversation keeps using an instance that has already started.
 *
 * Nothing is stored: the app sends the conversation along each time.
 */
export const conversation = onCall<unknown, Promise<ConversationResponse>>(
  { secrets: [openaiApiKey], memory: '512MiB' },
  async ({ auth, data }) => {
    if (!auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in to have a conversation.');
    }
    const request = parseConversationRequest(data);

    if (auth.token?.admin) return answerRequest(request, speak);

    await assertNotKilled('ai');
    await reserveRequest(auth.uid, request.action);
    const silent = await isKilled('audio');
    return answerRequest(request, silent ? async () => null : speak);
  }
);
