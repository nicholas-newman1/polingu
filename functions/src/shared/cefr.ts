import type OpenAI from 'openai' with { 'resolution-mode': 'import' };
import { CHAT_MODEL_PARAMS, createOpenAI } from './openai.js';

export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** The level a sentence gets when the model can't give one. */
export const FALLBACK_CEFR_LEVEL: CEFRLevel = 'B1';

export function isCEFRLevel(value: unknown): value is CEFRLevel {
  return typeof value === 'string' && (CEFR_LEVELS as string[]).includes(value);
}

/** Asks the model for a CEFR level; throws if the request fails. */
export async function requestCEFRLevel(
  openai: OpenAI,
  polish: string,
  options?: { timeout: number; maxRetries: number }
): Promise<CEFRLevel | null> {
  const completion = await openai.chat.completions.create(
    {
      ...CHAT_MODEL_PARAMS,
      messages: [
        {
          role: 'system',
          content:
            'You assess Polish sentences for CEFR level. Respond with ONLY the level: A1, A2, B1, B2, C1, or C2.',
        },
        { role: 'user', content: polish },
      ],
      temperature: 0.2,
      max_completion_tokens: 10,
    },
    options
  );
  const levelResponse = completion.choices[0]?.message?.content?.trim().toUpperCase();
  return isCEFRLevel(levelResponse) ? levelResponse : null;
}

/**
 * The example triggers level a word's sentences one after another and are stopped after a
 * minute. Two attempts of six seconds leave room for the four sentences of a verb card even
 * when the model hangs. The client's own retries are off, as they can wait far longer.
 */
const ASSESS_ATTEMPTS = 2;
const ASSESS_OPTIONS = { timeout: 6_000, maxRetries: 0 };

/** A sentence's CEFR level, or null when the model fails or answers something else twice. */
export async function assessSentenceCEFR(
  polish: string,
  apiKey: string
): Promise<CEFRLevel | null> {
  const openai = await createOpenAI(apiKey);
  for (let attempt = 1; attempt <= ASSESS_ATTEMPTS; attempt++) {
    try {
      const level = await requestCEFRLevel(openai, polish, ASSESS_OPTIONS);
      if (level) return level;
    } catch (error) {
      console.error(`CEFR assessment failed (attempt ${attempt}):`, error);
    }
  }
  return null;
}
