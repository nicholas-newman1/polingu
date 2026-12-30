// The server's copies are in functions/src/shared/conversation.ts and conversationPrompts.ts;
// functions/ can't import app code.

/** Levels the partner can speak at. */
export const CONVERSATION_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type ConversationLevel = (typeof CONVERSATION_LEVELS)[number];

export type Partner = 'woman' | 'man';

/** The grammatical forms a learner uses about themselves, as in zrobiłam or zrobiłem. */
export type LearnerForms = 'feminine' | 'masculine';

export interface ConversationSetup {
  /** The situation, in English, as the partner is told it. */
  scene: string;
  partner: Partner;
  level: ConversationLevel;
  forms: LearnerForms;
  /** Polish words the learner is practising, for the partner to use where they fit. */
  words: string[];
}

/** A Polish line to listen to. `audioUrl` is null when it could not be read aloud. */
export interface SpokenLine {
  polish: string;
  english: string;
  audioUrl: string | null;
}

/** Something the learner said, with what a Polish speaker would have said instead. */
export interface Correction extends SpokenLine {
  said: string;
  why: string;
}

export interface Recap {
  wentWell: string;
  corrections: Correction[];
}

export type ConversationLine =
  | ({ role: 'partner' } & SpokenLine)
  /** `text` is what the learner was heard saying, mistakes and all. */
  | { role: 'learner'; text: string };
