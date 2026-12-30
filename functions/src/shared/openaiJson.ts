import { HttpsError } from 'firebase-functions/https';
import type OpenAI from 'openai' with { 'resolution-mode': 'import' };
import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions' with {
  'resolution-mode': 'import',
};
import { stripMarkdownCodeFences } from './json.js';

interface JsonCompletionOptions {
  /** Timeout (ms) and retries, in place of the client's ten minutes and two. */
  request?: { timeout: number; maxRetries: number };
  /** Keeps an answer that can't be used out of the logs, when it is about what someone said. */
  personal?: boolean;
}

/**
 * Runs a chat completion that must answer in JSON. `validate` should throw when the
 * parsed shape is wrong; it may also normalise the parsed value in place.
 */
export async function requestJsonCompletion<T>(
  openai: OpenAI,
  params: ChatCompletionCreateParamsNonStreaming,
  validate: (parsed: T) => void,
  { request, personal = false }: JsonCompletionOptions = {}
): Promise<T> {
  const completion = await openai.chat.completions.create(params, request);

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new HttpsError('internal', 'No response from AI.');
  }

  try {
    const parsed = JSON.parse(stripMarkdownCodeFences(content)) as T;
    validate(parsed);
    return parsed;
  } catch {
    console.error(
      'Failed to parse AI response:',
      personal ? `${content.length} characters, not logged` : content
    );
    throw new HttpsError('internal', 'Failed to parse AI response.');
  }
}
