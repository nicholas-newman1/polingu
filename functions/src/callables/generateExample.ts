import { onCall, HttpsError } from 'firebase-functions/https';
import { CHAT_MODEL_PARAMS, createConfiguredOpenAI } from '../shared/openai.js';
import { openaiApiKey } from '../shared/secrets.js';
import { requestJsonCompletion } from '../shared/openaiJson.js';
import { polishForms } from '../shared/aspectPair.js';

interface GenerateExampleRequest {
  polish: string;
  english: string;
  partOfSpeech?: string;
  gender?: string;
  context?: string;
}

interface GeneratedExample {
  polish: string;
  english: string;
  meaning?: string;
}

interface GenerateExampleResponse {
  examples: GeneratedExample[];
}

const ONE_FORM_REQUIREMENTS = `- If the word has multiple meanings, provide one sentence for each distinct meaning, the most common first
- If the word has only one meaning, provide 2-3 sentences showing different contexts/usages
- Include a short "meaning" hint (1-2 words) when there are multiple meanings`;

/** For a card such as "robić / zrobić", whose forms each need sentences of their own. */
const SEVERAL_FORMS_REQUIREMENTS = `- Provide 1-2 sentences for each form, in the order the forms are given
- Use only one of the forms in each sentence, in a situation where that form is the natural choice. For the two aspects of a verb, that means an ongoing, repeated or general action for the imperfective and a single completed action for the perfective
- Always set "meaning" to the form the sentence uses, exactly as given above`;

export const generateExample = onCall<GenerateExampleRequest, Promise<GenerateExampleResponse>>(
  { secrets: [openaiApiKey] },
  async (request) => {
    if (!request.auth?.token.admin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }

    const { polish, english, partOfSpeech, gender, context } = request.data;

    if (!polish || typeof polish !== 'string') {
      throw new HttpsError('invalid-argument', 'Polish word is required.');
    }

    if (!english || typeof english !== 'string') {
      throw new HttpsError('invalid-argument', 'English translation is required.');
    }

    const openai = await createConfiguredOpenAI();

    const forms = polishForms(polish);
    const severalForms = forms.length > 1;

    const promptParts = [
      severalForms
        ? `Generate natural Polish example sentences for a flashcard that holds ${forms.length} forms: ${forms.map((form) => `"${form}"`).join(' and ')} (${english}).`
        : `Generate 2-3 natural Polish example sentences using the word "${polish}" (${english}).`,
    ];

    if (partOfSpeech) {
      promptParts.push(`Part of speech: ${partOfSpeech}`);
    }
    if (gender) {
      promptParts.push(`Gender: ${gender}`);
    }
    if (context) {
      promptParts.push(`Additional context: ${context}`);
    }

    promptParts.push(`
Requirements:
${severalForms ? SEVERAL_FORMS_REQUIREMENTS : ONE_FORM_REQUIREMENTS}
- Keep sentences at A2-B1 difficulty level (intermediate learner)
- Each sentence should clearly demonstrate the word's meaning and typical usage
- Use natural, everyday Polish
- The word may be conjugated/declined as appropriate

Respond with ONLY valid JSON (no markdown):
{ "examples": [{ "polish": "...", "english": "...", "meaning": "..." }, ...] }

The "meaning" field is optional - only include it when the requirements above ask for it.`);

    return requestJsonCompletion<GenerateExampleResponse>(
      openai,
      {
        ...CHAT_MODEL_PARAMS,
        messages: [
          {
            role: 'system',
            content:
              'You are a Polish language expert helping create example sentences for vocabulary flashcards. Always respond with valid JSON only, no markdown formatting.',
          },
          {
            role: 'user',
            content: promptParts.join('\n'),
          },
        ],
        temperature: 0.8,
        max_completion_tokens: 500,
      },
      (parsed) => {
        if (!parsed.examples || !Array.isArray(parsed.examples) || parsed.examples.length === 0) {
          throw new Error('Invalid response structure');
        }
        for (const ex of parsed.examples) {
          if (!ex.polish || !ex.english) {
            throw new Error('Invalid example structure');
          }
        }
      }
    );
  }
);
