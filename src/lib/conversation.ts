import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { encodeSpeech } from './audio/speech';
import type {
  ConversationLine,
  ConversationSetup,
  Correction,
  Recap,
  SpokenLine,
} from '../types/conversation';

// Keep in step with functions/src/shared/conversation.ts, which checks the same limits.
const MAX_HISTORY_LINES = 60;
const MAX_HISTORY_LENGTH = 6_000;
export const MAX_SCENE_LENGTH = 400;
export const MAX_PHRASE_LENGTH = 200;

/** Longer than the server takes to give up, so its own answer arrives first. */
const TIMEOUT_MS = {
  // The recording has to be sent first, which takes a while on a slow connection.
  transcribe: 70_000,
  reply: 30_000,
  phrase: 30_000,
  recap: 45_000,
};

// --- Errors ----------------------------------------------------------------------------

/** A request that failed, with a message for the learner. */
export class ConversationError extends Error {
  /** Whether the same request could work next time. */
  readonly canRetry: boolean;

  constructor(message: string, canRetry: boolean) {
    super(message);
    this.name = 'ConversationError';
    this.canRetry = canRetry;
  }
}

const LIMIT_PREFIX = 'CONVERSATION_LIMIT_DAILY:';

/** What to tell the learner about an error, and `action`, what was asked for. */
export function toConversationError(error: unknown, action?: Action): ConversationError {
  if (error instanceof ConversationError) return error;
  const { code, message } = error as { code?: string; message?: string };
  if (message?.startsWith(LIMIT_PREFIX)) {
    const time = new Date(message.slice(LIMIT_PREFIX.length)).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    // Recaps are counted apart, so the learner may still be able to talk.
    return new ConversationError(
      action === 'recap'
        ? `You've reached today's limit for recaps. You can have another after ${time}.`
        : `You've reached today's limit. You can go on talking after ${time}.`,
      false
    );
  }
  if (!navigator.onLine) {
    return new ConversationError("You're offline. Connect, then try again.", true);
  }
  if (code === 'functions/unavailable') {
    return new ConversationError(
      'Conversations are temporarily unavailable. Please try again later.',
      true
    );
  }
  if (code === 'functions/unauthenticated') {
    // Guests can't start one, so this is a session that ended or a browser App Check refused.
    return new ConversationError(
      "Your sign-in couldn't be checked. Reload the page, then try again.",
      true
    );
  }
  console.error('Conversation request failed:', error);
  return new ConversationError('Something went wrong. Please try again.', true);
}

// --- What the conversation function takes and gives --------------------------------------

/** As the server sends it: `audio` is an MP3 in base64, or null when there is only the text. */
export type WithAudio<T extends SpokenLine> = Omit<T, 'audioUrl'> & { audio: string | null };

interface HistoryLine {
  role: 'partner' | 'learner';
  text: string;
}

type Action = keyof typeof TIMEOUT_MS;

async function request<T>(action: Action, fields: object): Promise<T> {
  try {
    const call = httpsCallable<object, T>(functions, 'conversation', {
      timeout: TIMEOUT_MS[action],
    });
    return (await call({ action, ...fields })).data;
  } catch (error) {
    throw toConversationError(error, action);
  }
}

/** The end of the conversation, as much of it as the server takes. */
export function recentHistory(lines: ConversationLine[]): HistoryLine[] {
  const history = lines.map((line) => ({
    role: line.role,
    text: line.role === 'partner' ? line.polish : line.text,
  }));
  let first = history.length;
  let length = 0;
  while (first > 0 && history.length - first < MAX_HISTORY_LINES) {
    length += history[first - 1].text.length;
    if (length > MAX_HISTORY_LENGTH) break;
    first--;
  }
  return history.slice(first);
}

/** Writes down what was said in a recording. Empty when nothing was. */
export async function transcribe(recording: Blob): Promise<string> {
  let speech: string | null;
  try {
    speech = await encodeSpeech(recording);
  } catch (error) {
    console.error('Failed to read a recording:', error);
    throw new ConversationError("That recording couldn't be read. Please say it again.", false);
  }
  if (!speech) return '';
  return (await request<{ heard: string }>('transcribe', { speech })).heard;
}

/** The partner's next line, or their first when there are no lines yet. */
export function requestReply(setup: ConversationSetup, lines: ConversationLine[]) {
  return request<WithAudio<SpokenLine> & { ended: boolean }>('reply', {
    setup,
    history: recentHistory(lines),
  });
}

/** How to say something, given in English, at this point in the conversation. */
export function requestPhrase(
  setup: ConversationSetup,
  lines: ConversationLine[],
  english: string
) {
  return request<WithAudio<SpokenLine>>('phrase', {
    setup,
    history: recentHistory(lines),
    english,
  });
}

/** What went well, and what a Polish speaker would say differently. */
export function requestRecap(setup: ConversationSetup, lines: ConversationLine[]) {
  return request<Omit<Recap, 'corrections'> & { corrections: WithAudio<Correction>[] }>('recap', {
    setup,
    history: recentHistory(lines),
  });
}
