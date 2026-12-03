import type { DocumentData } from 'firebase-admin/firestore';
import { db } from './firebase.js';
import { CHAT_MODEL_PARAMS, createConfiguredOpenAI } from './openai.js';
import { requestJsonCompletion } from './openaiJson.js';

/**
 * Vocabulary cards hold both aspects of a verb as "imperfective / perfective"
 * (e.g. "robić / zrobić"). These helpers find a verb's partner.
 */

const ASPECT_PAIR_SEPARATOR = ' / ';

/** Longest Polish (or English) accepted when looking up a pair. */
export const MAX_ASPECT_PAIR_INPUT_LENGTH = 60;
export const MAX_ASPECT_PAIR_ENGLISH_LENGTH = 200;

export interface AspectPair {
  imperfective: string;
  perfective: string;
  /** "imperfective / perfective", as the card shows it. */
  combined: string;
}

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

/** One verb infinitive, optionally reflexive: letters ending in -ć or -c, then maybe "się". */
const INFINITIVE = /^[a-ząćęłńóśźż]+(?:ć|c)(?: się)?$/;

/** Whether `polish` could be a single verb infinitive (nouns ending in -ć or -c pass too). */
export function looksLikeInfinitive(polish: string): boolean {
  return INFINITIVE.test(normalize(polish));
}

/** Whether a card already holds two forms ("robić / zrobić", "wyczuwać, wyczuć"). */
export function holdsTwoForms(polish: string): boolean {
  return /[/,]/.test(polish);
}

export function combineAspectPair(imperfective: string, perfective: string): AspectPair {
  const impf = normalize(imperfective);
  const pf = normalize(perfective);
  return { imperfective: impf, perfective: pf, combined: `${impf}${ASPECT_PAIR_SEPARATOR}${pf}` };
}

/** The forms a card's Polish holds: both sides of "robić / zrobić", or the one word. */
export function polishForms(polish: string): string[] {
  return polish
    .split(/\s*[/]\s*/)
    .map(normalize)
    .filter(Boolean);
}

/** A verb's ja and ty forms by infinitive ("robić" → "robię, robisz"). */
export type VerbForms = Record<string, string>;

/** One conjugated form, optionally followed by "się". */
const CONJUGATED_FORM = /^[a-ząćęłńóśźż]+(?: się)?$/;

/**
 * The hint a verb card shows: the ja / ty forms of each verb it holds, in the card's order
 * ("robię, robisz / zrobię, zrobisz"). Null unless every verb on the card has forms.
 * The client's copy in src/lib/utils/aspectPairs.ts follows the same rule.
 */
export function conjugationHint(polish: string, forms: VerbForms): string | null {
  const parts = polishForms(polish).map((form) => forms[form]);
  return parts.length && parts.every(Boolean) ? parts.join(' / ') : null;
}

const ASPECT_PAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    isVerb: { type: 'boolean' },
    imperfective: { type: ['string', 'null'] },
    perfective: { type: ['string', 'null'] },
    conjugations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          infinitive: { type: 'string' },
          ja: { type: 'string' },
          ty: { type: 'string' },
        },
        required: ['infinitive', 'ja', 'ty'],
      },
    },
  },
  required: ['isVerb', 'imperfective', 'perfective', 'conjugations'],
} as const;

const ASPECT_PAIR_SYSTEM_PROMPT = `You are a Polish linguist helping a learner's flashcards.
You get a Polish word and its English meaning. Decide whether it is a single verb infinitive.
If it is, give its standard aspect pair for that meaning, as a learner's dictionary gives it:
"imperfective" and "perfective" infinitives, one of which must be exactly the given word.
Keep "się" on both when the given verb has it.
Use null for both when the verb has no real partner in that sense: imperfective-only or
perfective-only verbs, modal verbs, bi-aspectual verbs, a perfective that only means "for a
while" (popracować) or "once" (ziewnąć), or motion verbs like chodzić whose pair belongs to
another verb (iść / pójść).
In "conjugations", give the ja and ty forms of the given verb and of its partner, if it has one:
present tense for an imperfective verb, simple future for a perfective one, with "się" after the
verb as a dictionary gives it, e.g. {"infinitive": "uczyć się", "ja": "uczę się", "ty": "uczysz się"}.
Leave out a verb that has no ja or ty form in normal use, such as impersonal padać or brakować.
Use an empty list when the word is not a verb.
Answer in JSON: {"isVerb": boolean, "imperfective": string|null, "perfective": string|null,
"conjugations": [{"infinitive": string, "ja": string, "ty": string}]}.`;

export interface AspectPairAnswer {
  isVerb: boolean;
  pair: AspectPair | null;
  /** The ja / ty forms of the asked verb and of its partner, where known. */
  forms: VerbForms;
}

/** The model's conjugations for `verbs` that look right: real forms, "się" where the verb has it. */
function toVerbForms(conjugations: unknown, verbs: string[]): VerbForms {
  const forms: VerbForms = {};
  if (!Array.isArray(conjugations)) return forms;
  for (const entry of conjugations as { infinitive?: unknown; ja?: unknown; ty?: unknown }[]) {
    const infinitive = typeof entry?.infinitive === 'string' ? normalize(entry.infinitive) : '';
    const ja = typeof entry?.ja === 'string' ? normalize(entry.ja) : '';
    const ty = typeof entry?.ty === 'string' ? normalize(entry.ty) : '';
    const reflexive = infinitive.endsWith(' się');
    const valid =
      verbs.includes(infinitive) &&
      [ja, ty].every((f) => CONJUGATED_FORM.test(f) && f.endsWith(' się') === reflexive);
    if (valid) forms[infinitive] = `${ja}, ${ty}`;
  }
  return forms;
}

/**
 * Checks the model's answer for `polish`: both forms must be infinitives and one of them
 * must be the word asked about. Throws when the answer has the wrong shape.
 */
export function toAspectPairAnswer(parsed: unknown, polish: string): AspectPairAnswer {
  const value = parsed as {
    isVerb?: unknown;
    imperfective?: unknown;
    perfective?: unknown;
    conjugations?: unknown;
  };
  if (typeof value?.isVerb !== 'boolean') throw new Error('isVerb missing');
  const asked = normalize(polish);
  if (!value.isVerb) return { isVerb: false, pair: null, forms: {} };
  const { imperfective, perfective } = value;
  const pair =
    typeof imperfective === 'string' && typeof perfective === 'string'
      ? combineAspectPair(imperfective, perfective)
      : null;
  const valid =
    pair !== null &&
    pair.imperfective !== pair.perfective &&
    looksLikeInfinitive(pair.imperfective) &&
    looksLikeInfinitive(pair.perfective) &&
    (pair.imperfective === asked || pair.perfective === asked);
  const verbs = valid ? [pair.imperfective, pair.perfective] : [asked];
  return {
    isVerb: true,
    pair: valid ? pair : null,
    forms: toVerbForms(value.conjugations, verbs),
  };
}

/** A conjugation-deck verb's ja / ty forms: present tense, or simple future if perfective. */
function formsOfVerbDoc(verb: DocumentData): string | undefined {
  const tense = verb.conjugations?.[verb.aspect === 'Perfective' ? 'future' : 'present'];
  const ja = tense?.['1sg']?.pl;
  const ty = tense?.['2sg']?.pl;
  return typeof ja === 'string' && typeof ty === 'string' && ja && ty ? `${ja}, ${ty}` : undefined;
}

/** The pair (and forms) the conjugation deck's `verbs` collection records for `polish`. */
async function aspectPairFromVerbs(polish: string): Promise<AspectPairAnswer | null> {
  const asked = normalize(polish);
  const snap = await db.collection('verbs').where('infinitive', '==', asked).limit(1).get();
  const verb = snap.docs[0]?.data();
  if (!verb?.aspectPair) return null;
  const partner = (await db.collection('verbs').doc(String(verb.aspectPair)).get()).data();
  if (!partner?.infinitive) return null;
  const pair =
    verb.aspect === 'Perfective'
      ? combineAspectPair(partner.infinitive, asked)
      : combineAspectPair(asked, partner.infinitive);
  const forms: VerbForms = {};
  for (const [infinitive, doc] of [
    [asked, verb],
    [normalize(partner.infinitive), partner],
  ] as const) {
    const found = formsOfVerbDoc(doc);
    if (found) forms[infinitive] = found;
  }
  return { isVerb: true, pair, forms };
}

async function aspectPairFromModel(polish: string, english: string): Promise<AspectPairAnswer> {
  const openai = await createConfiguredOpenAI();
  let answer: AspectPairAnswer = { isVerb: false, pair: null, forms: {} };
  await requestJsonCompletion<unknown>(
    openai,
    {
      ...CHAT_MODEL_PARAMS,
      messages: [
        { role: 'system', content: ASPECT_PAIR_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify({ polish: normalize(polish), english }) },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'aspect_pair', strict: true, schema: ASPECT_PAIR_SCHEMA },
      },
      temperature: 0,
      max_completion_tokens: 200,
    },
    (parsed) => {
      answer = toAspectPairAnswer(parsed, polish);
    }
  );
  return answer;
}

/**
 * The aspect pair for a vocabulary word: from the `verbs` collection when it records one,
 * else from the model. Callers must limit who can reach this; the model call costs money.
 */
export async function findAspectPair(polish: string, english: string): Promise<AspectPairAnswer> {
  return (await aspectPairFromVerbs(polish)) ?? aspectPairFromModel(polish, english);
}
