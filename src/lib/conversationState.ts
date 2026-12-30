import type { ConversationLine, ConversationSetup, Recap, SpokenLine } from '../types/conversation';

/** What a conversation is about, and with whom. */
export interface ConversationTopic {
  title: string;
  /** Who the learner is talking to, e.g. "Barista". */
  partnerName: string;
  setup: ConversationSetup;
}

/** What the server is asked for, one at a time. */
export type ConversationStep = 'transcribe' | 'reply' | 'recap';

export interface ConversationState {
  view: 'setup' | 'talk' | 'recap';
  topic: ConversationTopic | null;
  lines: ConversationLine[];
  waitingFor: ConversationStep | null;
  failure: { step: ConversationStep; message: string; canRetry: boolean } | null;
  /** The last recording had no words in it. */
  nothingHeard: boolean;
  /** Both have said goodbye. */
  ended: boolean;
  /** The answer to "How do I say…?", until the learner has had their turn. */
  phrase: SpokenLine | null;
  recap: Recap | null;
}

export type ConversationAction =
  | { type: 'started'; topic: ConversationTopic }
  | { type: 'waiting'; step: ConversationStep }
  | { type: 'failed'; step: ConversationStep; message: string; canRetry: boolean }
  | { type: 'heard'; text: string }
  | { type: 'replied'; line: SpokenLine; ended: boolean }
  | { type: 'took-back' }
  | { type: 'phrase-found'; phrase: SpokenLine }
  | { type: 'phrase-dismissed' }
  | { type: 'recapped'; recap: Recap }
  | { type: 'went-on' }
  | { type: 'reset' };

export const NO_CONVERSATION: ConversationState = {
  view: 'setup',
  topic: null,
  lines: [],
  waitingFor: null,
  failure: null,
  nothingHeard: false,
  ended: false,
  phrase: null,
  recap: null,
};

export const hasSpoken = (lines: ConversationLine[]) =>
  lines.some((line) => line.role === 'learner');

export function conversationReducer(
  state: ConversationState,
  action: ConversationAction
): ConversationState {
  switch (action.type) {
    case 'started':
      return { ...NO_CONVERSATION, view: 'talk', topic: action.topic };

    case 'waiting':
      return {
        ...state,
        view: action.step === 'recap' ? 'recap' : 'talk',
        waitingFor: action.step,
        failure: null,
        nothingHeard: false,
      };

    case 'failed': {
      const { step, message, canRetry } = action;
      return { ...state, waitingFor: null, failure: { step, message, canRetry } };
    }

    case 'heard':
      if (!action.text) return { ...state, waitingFor: null, nothingHeard: true };
      return {
        ...state,
        waitingFor: null,
        phrase: null,
        lines: [...state.lines, { role: 'learner', text: action.text }],
      };

    case 'replied':
      return {
        ...state,
        waitingFor: null,
        ended: action.ended,
        lines: [...state.lines, { role: 'partner', ...action.line }],
      };

    case 'took-back': {
      const lastTurn = state.lines.map((line) => line.role).lastIndexOf('learner');
      if (lastTurn === -1) return state;
      return {
        ...state,
        waitingFor: null,
        failure: null,
        ended: false,
        lines: state.lines.slice(0, lastTurn),
      };
    }

    case 'phrase-found':
      return { ...state, phrase: action.phrase };

    case 'phrase-dismissed':
      return { ...state, phrase: null };

    case 'recapped':
      return { ...state, waitingFor: null, recap: action.recap };

    case 'went-on':
      return { ...state, view: 'talk', waitingFor: null, failure: null };

    case 'reset':
      return NO_CONVERSATION;
  }
}
