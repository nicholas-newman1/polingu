import { getFunctions } from 'firebase/functions';
import { callable } from './callable';
import { app } from './firebase';
import type { VerbForms } from './utils/aspectPairs';

const functions = getFunctions(app);

export interface AspectPair {
  imperfective: string;
  perfective: string;
  /** "imperfective / perfective", as the card shows it. */
  combined: string;
}

interface SuggestAspectPairRequest {
  polish: string;
  english?: string;
}

export interface SuggestAspectPairResponse {
  isVerb: boolean;
  pair: AspectPair | null;
  /** The ja / ty forms of the asked verb and of its partner, by infinitive. */
  forms: VerbForms;
}

const suggestAspectPairFn = callable<SuggestAspectPairRequest, SuggestAspectPairResponse>(
  functions,
  'suggestAspectPair'
);

/** Admin only: the verb's aspect pair (null when it has none or isn't a verb) and its forms. */
export async function suggestAspectPair(
  polish: string,
  english: string
): Promise<SuggestAspectPairResponse> {
  const result = await suggestAspectPairFn({ polish, english });
  return result.data;
}
