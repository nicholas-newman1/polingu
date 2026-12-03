import { normalizeVocabularyPrefill } from './normalizeVocabularyPrefill';

/**
 * A verb card holds both aspects as "imperfective / perfective" (e.g. "robić / zrobić").
 * The server keeps its own copy of these rules in functions/src/shared/aspectPair.ts
 * (functions/ cannot import app code).
 */

/** The forms a card's Polish holds: both sides of "robić / zrobić", or the one word. */
export function polishForms(polish: string): string[] {
  return polish.split('/').map(normalizeVocabularyPrefill).filter(Boolean);
}

/** Whether two cards' Polish share a form, so adding one would duplicate the other. */
export function sharesPolishForm(a: string, b: string): boolean {
  const formsOfB = new Set(polishForms(b));
  return polishForms(a).some((form) => formsOfB.has(form));
}

/** One verb infinitive, optionally reflexive: letters ending in -ć or -c, then maybe "się". */
const INFINITIVE = /^[a-ząćęłńóśźż]+(?:ć|c)(?: się)?$/;

/** Whether `polish` could be a single verb infinitive worth looking up a pair for. */
export function looksLikeInfinitive(polish: string): boolean {
  return INFINITIVE.test(polish.trim().toLowerCase().replace(/\s+/g, ' '));
}

/** A verb's ja and ty forms by infinitive ("robić" → "robię, robisz"). */
export type VerbForms = Record<string, string>;

/**
 * The hint a verb card shows: the ja / ty forms of each verb it holds, in the card's order
 * ("robię, robisz / zrobię, zrobisz"). An entry for the card's whole Polish wins, which is how
 * an impersonal verb gets its own wording. Null unless every verb on the card has forms.
 */
export function conjugationHint(polish: string, forms: VerbForms): string | null {
  const whole = polishForms(polish).join(' / ');
  if (forms[whole]) return forms[whole];
  const parts = polishForms(polish).map((form) => forms[form]);
  return parts.length && parts.every(Boolean) ? parts.join(' / ') : null;
}

/** The notes with the hint as their first line, unless a line of them already is the hint. */
export function withHint(notes: string | undefined, hint: string | null): string | undefined {
  const text = notes?.trim() ?? '';
  if (!hint || text.split('\n').some((line) => line.trim() === hint)) return text || undefined;
  return text ? `${hint}\n${text}` : hint;
}

/** The Polish as it should be spoken: "robić / zrobić" is read with a pause, not "slash". */
export function speakableVocabulary(polish: string): string {
  return polish.replace(/\s*\/\s*/g, ', ');
}
