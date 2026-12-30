import type OpenAI from 'openai' with { 'resolution-mode': 'import' };
import { MAX_LINE_LENGTH, SPEECH_SAMPLE_RATE, type Partner } from './conversation.js';
import { TTS_VOICE } from './config.js';
import { synthesizeChunkedTTS } from './tts.js';

/** Google's most natural voices, so listening to a partner is close to listening to a person. */
const PARTNER_VOICES: Record<Partner, typeof TTS_VOICE> = {
  woman: { languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Aoede' },
  man: { languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Achird' },
};

/**
 * Transcription models tidy up what they hear. A recap can only help with mistakes that
 * survive this step, so the prompt asks for them, with examples.
 */
const TRANSCRIPTION_PROMPT =
  'A learner is practising spoken Polish in a role play. Write down exactly what they say, word ' +
  'for word. Keep their grammar mistakes, wrong word endings and repeated words. Do not correct ' +
  "anything. If they switch to English, write the English words in English. Endings that don't " +
  'agree stay as spoken, for example "nowy książka" or "do szkoła". Write Polish words in normal ' +
  'Polish spelling, with Polish letters.';

/** The client's own defaults are ten minutes and two retries, far too long to wait mid-talk. */
const TRANSCRIPTION_OPTIONS = { timeout: 15_000, maxRetries: 1 };

const SPEAK_DEADLINE_MS = 6_000;

/** Puts a WAV header on raw 16-bit mono samples. */
function toWav(samples: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SPEECH_SAMPLE_RATE, 24);
  header.writeUInt32LE(SPEECH_SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

/** Writes down what a learner said, mistakes and all. Empty when they said nothing. */
export async function transcribeLearner(openai: OpenAI, speech: Buffer): Promise<string> {
  const { toFile } = await import('openai');
  const { text } = await openai.audio.transcriptions.create(
    {
      model: 'gpt-transcribe',
      file: await toFile(toWav(speech), 'speech.wav', { type: 'audio/wav' }),
      languages: ['pl', 'en'],
      prompt: TRANSCRIPTION_PROMPT,
    },
    TRANSCRIPTION_OPTIONS
  );
  return /\p{L}|\p{N}/u.test(text) ? text.trim().slice(0, MAX_LINE_LENGTH) : '';
}

async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Not finished after ${ms} ms.`)), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads a line aloud and returns the MP3 in base64: in a partner's voice, or the cards' voice
 * without one. Null when that fails, as a line without sound beats no line at all.
 */
export async function speak(polish: string, partner?: Partner): Promise<string | null> {
  try {
    const voice = partner ? PARTNER_VOICES[partner] : TTS_VOICE;
    const audio = await withDeadline(synthesizeChunkedTTS(polish, voice), SPEAK_DEADLINE_MS);
    return audio.toString('base64');
  } catch (error) {
    console.error('Failed to read a conversation line aloud:', error);
    return null;
  }
}
