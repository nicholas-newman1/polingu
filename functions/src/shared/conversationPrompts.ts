import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions' with {
  'resolution-mode': 'import',
};
import type {
  ConversationLevel,
  ConversationLine,
  ConversationSetup,
  LearnerForms,
} from './conversation.js';

export interface SpokenLine {
  polish: string;
  english: string;
}

export interface PartnerReply extends SpokenLine {
  /** Both have said goodbye, so there is nothing left to answer. */
  ended: boolean;
}

export interface Correction extends SpokenLine {
  /** What the learner said; `polish` is what a Polish speaker would say. */
  said: string;
  why: string;
}

export interface Recap {
  wentWell: string;
  corrections: Correction[];
}

const MAX_CORRECTIONS = 5;
/** Also caps what reading one line aloud can cost. */
const MAX_SPOKEN_LENGTH = 300;
const MAX_NOTE_LENGTH = 600;
/** Enough of the conversation to tell what a phrase is for. */
const PHRASE_CONTEXT_LINES = 6;

// --- Prompts ---------------------------------------------------------------------------

const LEVEL_GUIDE: Record<ConversationLevel, string> = {
  A1: 'A1 (beginner). Use very short, simple sentences with the most common words, mostly in the present tense. Ask concrete questions they can answer in a few words, often offering two choices.',
  A2: 'A2 (elementary). Use short everyday sentences with common words, including simple past and future.',
  B1: 'B1 (intermediate). Use ordinary everyday Polish. Ask for reasons and opinions. Avoid rare words and idioms.',
  B2: 'B2 (upper intermediate). Use natural everyday Polish at normal complexity, common idioms included.',
};

const FORMS_OF_ADDRESS: Record<LearnerForms, string> = {
  feminine: 'Address them with feminine forms: pani, or byłaś when you say ty.',
  masculine: 'Address them with masculine forms: pan, or byłeś when you say ty.',
};

const LEARNERS_OWN_FORMS: Record<LearnerForms, string> = {
  feminine: 'The learner uses feminine forms about themselves (byłam, chciałabym).',
  masculine: 'The learner uses masculine forms about themselves (byłem, chciałbym).',
};

function partnerPrompt({ scene, partner, level, forms, words }: ConversationSetup): string {
  const wordsRule = words.length
    ? `\n- They are practising these words: ${words.join(', ')}. Use one now and then where it fits naturally. Leave them out where it doesn't.`
    : '';
  return `You play the other person in a spoken role play with someone who is learning Polish. They speak aloud, and you get an automatic transcript of what they said. Your lines are read aloud to them.

Situation: ${scene}
You are a ${partner}: use ${partner === 'woman' ? 'feminine' : 'masculine'} forms about yourself. ${FORMS_OF_ADDRESS[forms]}
Their level is ${LEVEL_GUIDE[level]}

How to talk:
- Speak only Polish, the way people really talk in this situation, and stay in character.
- Say one or two short sentences, about 20 words at most, then stop so they can speak. Give them something to answer: usually one question, never two.
- React to what they meant. Never correct, explain or comment on their Polish, however many mistakes it has, and don't repeat their sentence back in corrected form.
- Remember what they have already told you, and don't ask for it again.
- A word that makes no sense is probably a transcription error: go with the likeliest meaning. If you can't tell what they meant, ask the way a person would.
- They may use English for words they don't know. Understand it, and use the Polish for it in your reply where it fits.
- If they didn't understand you, say the same thing in simpler words.
- Keep the conversation going: when its business is done, move on to something else these two people would talk about. Only when they say goodbye, say goodbye too.
- Write numbers, prices and times as words. No emoji, stage directions, quotation marks or abbreviations.${wordsRule}

"polish" is your line. "english" is a natural English translation of it. "ended" is true only when this line is your goodbye after theirs.`;
}

/** The role play as someone outside it needs to know it. */
function describeRolePlay({ scene, partner, level, forms }: ConversationSetup): string {
  const [title, example] = partner === 'woman' ? ['pani', 'byłaś'] : ['pan', 'byłeś'];
  return `The situation, as the other person was told it, so "you" is them: ${scene}
The other person is a ${partner}: the learner calls them ${title}, or uses ty with forms like ${example} where the two are on such terms.
${LEARNERS_OWN_FORMS[forms]}
The learner's level is ${level}.`;
}

function phrasePrompt(setup: ConversationSetup): string {
  return `Someone learning Polish is in the middle of a spoken role play and doesn't know how to say something. You get what they want to say, in English, and the last lines of the conversation.

${describeRolePlay(setup)}

"polish": what a Polish speaker would say here to mean that: short, natural, at their level where possible. Only the words to say aloud, with numbers as words. If they ask for a single word, put it in a short sentence that fits the conversation.
"english": a natural English translation of "polish".`;
}

function recapPrompt(setup: ConversationSetup): string {
  return `You are a friendly teacher of Polish, looking back at a role play with a learner. You get its transcript, made by speech recognition: "partner" is the person they talked to, "learner" is the learner speaking aloud.

${describeRolePlay(setup)}

"corrections": up to ${MAX_CORRECTIONS} things in the learner's lines that a Polish speaker would say differently, the most useful first: wrong forms, wrong words, calling the other person by the wrong form, unnatural phrasing, and anything they said in English because they lacked the Polish. For each:
- "said": the learner's words, copied from the transcript: the one sentence it is about.
- "polish": the whole sentence a Polish speaker would say to mean the same. It becomes a flashcard, so it must be a full sentence that makes sense without the conversation: not "Dużą." but "Poproszę dużą kawę." Keep it at their level and change only what needs changing.
- "english": a natural English translation of "polish".
- "why": one short sentence in English on what changed and why. Name the right case or form.
Leave out: punctuation, capital letters and spelling, which come from the transcript; pauses, repeated words and restarts; short answers that are natural in speech; matters of taste; and words that look like recognition errors. List each mistake once. Never invent a mistake: if nothing needs changing, return no corrections.

"wentWell": one or two sentences in English, to the learner ("you"), on something specific they did well, quoting their Polish words in it. Don't mention mistakes.

Write "english", "why" and "wentWell" in English. Only words you quote are in Polish.`;
}

// --- Requests --------------------------------------------------------------------------

/**
 * A larger model than the rest of the app uses. Learners repeat these lines and save them as
 * cards, and of 120 lines the usual one got seven wrong, this one two. The fast tier costs
 * twice as much, but keeps the wait close to the usual model's.
 */
const MODEL_PARAMS = {
  model: 'gpt-6.1-terra',
  reasoning_effort: 'none',
  service_tier: 'fast',
} satisfies Partial<ChatCompletionCreateParamsNonStreaming>;

type JsonSchema = Record<string, unknown>;

const STRING: JsonSchema = { type: 'string' };

const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const LINE_SCHEMA = object({ polish: STRING, english: STRING });
const REPLY_SCHEMA = object({ polish: STRING, english: STRING, ended: { type: 'boolean' } });
const RECAP_SCHEMA = object({
  corrections: {
    type: 'array',
    items: object({ said: STRING, polish: STRING, english: STRING, why: STRING }),
  },
  wentWell: STRING,
});

const answerAs = (
  name: string,
  schema: JsonSchema
): Pick<ChatCompletionCreateParamsNonStreaming, 'response_format'> => ({
  response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
});

const transcript = (history: ConversationLine[]) =>
  history.map(({ role, text }) => ({ [role]: text }));

/** Asks for the partner's next line, or their first when nothing has been said yet. */
export function replyRequest(
  setup: ConversationSetup,
  history: ConversationLine[]
): ChatCompletionCreateParamsNonStreaming {
  return {
    ...MODEL_PARAMS,
    messages: [
      { role: 'system', content: partnerPrompt(setup) },
      { role: 'user', content: 'Start the role play with your first line.' },
      ...history.map(({ role, text }) => ({
        role: role === 'partner' ? ('assistant' as const) : ('user' as const),
        content: text,
      })),
    ],
    ...answerAs('reply', REPLY_SCHEMA),
    temperature: 0.7,
    max_completion_tokens: 400,
  };
}

/** Asks how to say `english` at this point in the conversation. */
export function phraseRequest(
  setup: ConversationSetup,
  history: ConversationLine[],
  english: string
): ChatCompletionCreateParamsNonStreaming {
  const conversation = transcript(history.slice(-PHRASE_CONTEXT_LINES));
  return {
    ...MODEL_PARAMS,
    messages: [
      { role: 'system', content: phrasePrompt(setup) },
      { role: 'user', content: JSON.stringify({ english, conversation }) },
    ],
    ...answerAs('phrase', LINE_SCHEMA),
    temperature: 0.2,
    max_completion_tokens: 400,
  };
}

/** Asks what went well, and what the learner could have said better. */
export function recapRequest(
  setup: ConversationSetup,
  history: ConversationLine[]
): ChatCompletionCreateParamsNonStreaming {
  return {
    ...MODEL_PARAMS,
    messages: [
      { role: 'system', content: recapPrompt(setup) },
      { role: 'user', content: JSON.stringify(transcript(history)) },
    ],
    ...answerAs('recap', RECAP_SCHEMA),
    temperature: 0.2,
    max_completion_tokens: 1_500,
  };
}

// --- Answers ---------------------------------------------------------------------------

function stringField(value: unknown, name: string, maxLength: number): string {
  const text = (value as Record<string, unknown> | null)?.[name];
  if (typeof text !== 'string' || !text.trim() || text.length > maxLength) {
    throw new Error(`${name} is missing or too long`);
  }
  return text.trim();
}

/** The model misspells "kaszlę" (I'm coughing) whenever a sentence starts with it. */
const fixSpelling = (polish: string) => polish.replace(/Kasśl/g, 'Kaszl');

/** Checks a line to be said aloud; throws when it is missing, empty or far too long. */
export function toSpokenLine(answer: unknown): SpokenLine {
  return {
    polish: fixSpelling(stringField(answer, 'polish', MAX_SPOKEN_LENGTH)),
    english: stringField(answer, 'english', MAX_NOTE_LENGTH),
  };
}

export function toPartnerReply(answer: unknown): PartnerReply {
  return { ...toSpokenLine(answer), ended: (answer as { ended?: unknown }).ended === true };
}

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');

function toCorrection(answer: unknown): Correction | null {
  try {
    const correction = {
      ...toSpokenLine(answer),
      said: stringField(answer, 'said', MAX_NOTE_LENGTH),
      why: stringField(answer, 'why', MAX_NOTE_LENGTH),
    };
    // Nothing but the transcript's punctuation or capitals differs.
    return wordsOf(correction.said) === wordsOf(correction.polish) ? null : correction;
  } catch {
    return null;
  }
}

/** Checks a recap, leaving out corrections that are unusable or change nothing. */
export function toRecap(answer: unknown): Recap {
  const { corrections } = answer as { corrections?: unknown };
  if (!Array.isArray(corrections)) throw new Error('corrections are missing');
  return {
    wentWell: stringField(answer, 'wentWell', MAX_NOTE_LENGTH),
    corrections: corrections
      .map(toCorrection)
      .filter((correction) => correction !== null)
      .slice(0, MAX_CORRECTIONS),
  };
}
