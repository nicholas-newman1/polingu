import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { fitContext, TranslationNoticeError } from './translate';
import type { NounGender, PartOfSpeech } from '../types/vocabulary';
import { explainWords, explanationKey } from './explainText';
import { saveExplanation } from './savedExplanations';

/** Keep in step with functions/src/shared/explanation.ts, which checks the same limits. */
const MAX_EXPLAIN_WORDS = 6;
const MAX_EXPLAIN_TEXT_LENGTH = 100;

export interface Synonym {
  word: string;
  nuance: string;
}

// The server's copy is functions/src/shared/explanation.ts; functions/ can't import app code.
export interface LexemeExplanation {
  lemma: string;
  lemmaTranslation: string;
  partOfSpeech: PartOfSpeech | null;
  formNote: string | null;
  gender: NounGender | null;
  genitiveSingular: string | null;
  // fallow-ignore-next-line code-duplication
  aspect: 'imperfective' | 'perfective' | 'biaspectual' | null;
  aspectPartner: string | null;
  presentForms: string | null;
  derivedFrom: string | null;
  contextNuance: string;
  alternativeReading: string | null;
  synonyms: Synonym[];
}

export interface PhraseWord {
  text: string;
  lemma: string;
  partOfSpeech: PartOfSpeech | null;
  formNote: string | null;
  gloss: string;
}

export interface PhraseExpression {
  text: string;
  lemma: string;
  translation: string;
}

export type Explanation =
  | { kind: 'lexeme'; lexeme: LexemeExplanation }
  | { kind: 'phrase'; words: PhraseWord[]; expressions: PhraseExpression[] }
  | { kind: 'none'; reason: string };

/** Whether `text` is short enough, and has a word, to ask for an explanation of. */
export function canExplain(text: string | null | undefined): text is string {
  if (!text || text.length > MAX_EXPLAIN_TEXT_LENGTH) return false;
  const count = explainWords(text).length;
  return count > 0 && count <= MAX_EXPLAIN_WORDS;
}

// --- The callable ----------------------------------------------------------------------

export class ExplainLimitError extends Error {
  readonly resetTime: string;

  constructor(resetTime: string) {
    super("You've used today's explanations.");
    this.name = 'ExplainLimitError';
    this.resetTime = resetTime;
  }
}

interface ExplainRequest {
  text: string;
  context?: string;
}

const explainFn = httpsCallable<ExplainRequest, { explanation: Explanation }>(
  functions,
  'explainTranslation'
);

/** Asks the server to explain `text` as it is used in `context`, and keeps the answer. */
export async function explainTranslation(text: string, context?: string): Promise<Explanation> {
  const key = explanationKey(text, context);
  try {
    const fitted = fitContext(context, text);
    const { data } = await explainFn(fitted ? { text, context: fitted } : { text });
    saveExplanation(key, data.explanation);
    return data.explanation;
  } catch (error: unknown) {
    const { code, message } = error as { code?: string; message?: string };
    if (message?.startsWith('EXPLAIN_LIMIT_DAILY:')) {
      throw new ExplainLimitError(message.slice('EXPLAIN_LIMIT_DAILY:'.length));
    }
    if (code === 'functions/unauthenticated') {
      throw new TranslationNoticeError('Sign in', 'Sign in to see more about words.');
    }
    if (code === 'functions/unavailable') {
      throw new TranslationNoticeError(
        'Unavailable',
        'Explanations are temporarily unavailable. Please try again later.'
      );
    }
    throw error;
  }
}
