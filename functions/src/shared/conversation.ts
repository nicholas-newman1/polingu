import { HttpsError } from 'firebase-functions/https';

/** Levels the partner can speak at. */
const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type ConversationLevel = (typeof LEVELS)[number];

const PARTNERS = ['woman', 'man'] as const;
export type Partner = (typeof PARTNERS)[number];

/** The grammatical forms the learner uses for themselves, which they choose in the app. */
const FORMS = ['feminine', 'masculine'] as const;
export type LearnerForms = (typeof FORMS)[number];

const ROLES = ['partner', 'learner'] as const;

export interface ConversationSetup {
  /** The situation, in English; built into the app or written by the learner. */
  scene: string;
  partner: Partner;
  level: ConversationLevel;
  forms: LearnerForms;
  /** Polish words the learner is practising, for the partner to use where they fit. */
  words: string[];
}

export interface ConversationLine {
  role: (typeof ROLES)[number];
  /** Polish, or whatever the learner was heard saying. */
  text: string;
}

export type ConversationRequest =
  | { action: 'transcribe'; speech: Buffer }
  | { action: 'reply'; setup: ConversationSetup; history: ConversationLine[] }
  | { action: 'phrase'; setup: ConversationSetup; history: ConversationLine[]; english: string }
  | { action: 'recap'; setup: ConversationSetup; history: ConversationLine[] };

// --- Limits ----------------------------------------------------------------------------
// The app's copies are in src/lib/conversation.ts; functions/ can't import app code.

const MAX_SCENE_LENGTH = 400;
const MAX_ENGLISH_LENGTH = 200;
const MAX_WORDS = 8;
const MAX_WORD_LENGTH = 40;
const MAX_HISTORY_LINES = 60;
const MAX_HISTORY_LENGTH = 6_000;
/** More than anyone says in MAX_SPEECH_SECONDS. */
export const MAX_LINE_LENGTH = 2_000;

/**
 * Speech arrives as raw 16-bit mono samples, so its size is its length: nothing about the
 * recording has to be believed, and no media container has to be parsed.
 */
export const SPEECH_SAMPLE_RATE = 16_000;
const BYTES_PER_SECOND = SPEECH_SAMPLE_RATE * 2;
const MAX_SPEECH_SECONDS = 120;
const MAX_SPEECH_BYTES = MAX_SPEECH_SECONDS * BYTES_PER_SECOND;
/** OpenAI refuses anything shorter. */
const MIN_SPEECH_BYTES = 0.1 * BYTES_PER_SECOND;

// --- Validation ------------------------------------------------------------------------

type Fields = Record<string, unknown>;

const invalid = (message: string) => new HttpsError('invalid-argument', message);

function fieldsOf(value: unknown, name: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid(`${name} is required.`);
  }
  return value as Fields;
}

function text(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== 'string') throw invalid(`${name} must be text.`);
  const trimmed = value.trim();
  if (!trimmed) throw invalid(`${name} is required.`);
  if (trimmed.length > maxLength) throw invalid(`${name} is too long.`);
  return trimmed;
}

function oneOf<T extends string>(value: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(value as T)) throw invalid(`${name} is not valid.`);
  return value as T;
}

function list(value: unknown, name: string, maxLength: number): unknown[] {
  if (!Array.isArray(value)) throw invalid(`${name} must be a list.`);
  if (value.length > maxLength) throw invalid(`${name} is too long.`);
  return value;
}

function parseSetup(value: unknown): ConversationSetup {
  const setup = fieldsOf(value, 'Setup');
  return {
    scene: text(setup.scene, 'Scene', MAX_SCENE_LENGTH),
    partner: oneOf(setup.partner, 'Partner', PARTNERS),
    level: oneOf(setup.level, 'Level', LEVELS),
    forms: oneOf(setup.forms, 'Forms', FORMS),
    words: list(setup.words ?? [], 'Words', MAX_WORDS).map((word) =>
      text(word, 'Word', MAX_WORD_LENGTH)
    ),
  };
}

function parseHistory(value: unknown): ConversationLine[] {
  const history = list(value, 'History', MAX_HISTORY_LINES).map((entry) => {
    const line = fieldsOf(entry, 'Line');
    return {
      role: oneOf(line.role, 'Role', ROLES),
      text: text(line.text, 'Line', MAX_LINE_LENGTH),
    };
  });
  const length = history.reduce((total, line) => total + line.text.length, 0);
  if (length > MAX_HISTORY_LENGTH) throw invalid('History is too long.');
  return history;
}

function parseSpeech(value: unknown): Buffer {
  if (typeof value !== 'string') throw invalid('Speech must be base64 text.');
  // Checked before decoding: base64 is a third longer than what it holds.
  if (value.length > Math.ceil(MAX_SPEECH_BYTES / 3) * 4) throw invalid('Speech is too long.');
  const speech = Buffer.from(value, 'base64');
  if (speech.length < MIN_SPEECH_BYTES || speech.length % 2 !== 0) {
    throw invalid('Speech is not valid.');
  }
  return speech;
}

/** Checks a request from the app; throws `invalid-argument` for anything out of bounds. */
export function parseConversationRequest(data: unknown): ConversationRequest {
  const request = fieldsOf(data, 'Request');

  switch (request.action) {
    case 'transcribe':
      return { action: 'transcribe', speech: parseSpeech(request.speech) };

    case 'reply': {
      const history = parseHistory(request.history);
      if (history.at(-1)?.role === 'partner') throw invalid("It is the learner's turn.");
      return { action: 'reply', setup: parseSetup(request.setup), history };
    }

    case 'phrase':
      return {
        action: 'phrase',
        setup: parseSetup(request.setup),
        history: parseHistory(request.history),
        english: text(request.english, 'English', MAX_ENGLISH_LENGTH),
      };

    case 'recap': {
      const history = parseHistory(request.history);
      if (!history.some((line) => line.role === 'learner')) {
        throw invalid('The learner has not said anything.');
      }
      return { action: 'recap', setup: parseSetup(request.setup), history };
    }

    default:
      throw invalid('Action is not valid.');
  }
}
