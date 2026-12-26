import type OpenAI from 'openai' with { 'resolution-mode': 'import' };
import { CHAT_MODEL_PARAMS, createOpenAI } from './openai.js';

export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** The level a sentence gets when the model can't give one. */
export const FALLBACK_CEFR_LEVEL: CEFRLevel = 'B1';

/**
 * Per attempt. The example triggers level a word's sentences one after another and are
 * stopped after a minute, so a model that hangs must fail in time for the rest.
 */
const CEFR_REQUEST_OPTIONS = { timeout: 6_000, maxRetries: 1 };

export function isCEFRLevel(value: unknown): value is CEFRLevel {
  return typeof value === 'string' && (CEFR_LEVELS as string[]).includes(value);
}

/** Asks the model for a CEFR level; throws if the request fails. */
export async function requestCEFRLevel(openai: OpenAI, polish: string): Promise<CEFRLevel | null> {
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
    CEFR_REQUEST_OPTIONS
  );
  const levelResponse = completion.choices[0]?.message?.content?.trim().toUpperCase();
  return isCEFRLevel(levelResponse) ? levelResponse : null;
}

export async function assessSentenceCEFR(
  polish: string,
  apiKey: string
): Promise<CEFRLevel | null> {
  try {
    return await requestCEFRLevel(await createOpenAI(apiKey), polish);
  } catch (error) {
    console.error('CEFR assessment failed:', error);
    return null;
  }
}
