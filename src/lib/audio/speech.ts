/**
 * How speech travels to and from the `conversation` function: the learner's as 16-bit mono
 * samples at 16 kHz, the partner's as MP3, both in base64.
 */

/** Must match SPEECH_SAMPLE_RATE and MAX_SPEECH_SECONDS in functions/src/shared/conversation.ts. */
const SAMPLE_RATE = 16_000;
export const MAX_SPEECH_SECONDS = 120;

/** Shorter than any word: a button tapped twice by mistake. */
const MIN_SPEECH_SECONDS = 0.3;

function toBase64(bytes: Uint8Array): string {
  // In pieces, as a call can't take a whole recording's worth of arguments.
  const pieceSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += pieceSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + pieceSize));
  }
  return btoa(binary);
}

/** The average of all channels, as whole numbers from -32768 to 32767. */
function toMonoSamples(audio: AudioBuffer): Int16Array {
  const length = Math.min(audio.length, MAX_SPEECH_SECONDS * SAMPLE_RATE);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i)
  );
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const level = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
    samples[i] = Math.round(Math.max(-1, Math.min(1, level)) * 0x7fff);
  }
  return samples;
}

/**
 * A recording as the server takes it, or null when it is too short to hold a word. Rejects
 * when the browser can't read the recording.
 */
export async function encodeSpeech(recording: Blob): Promise<string | null> {
  // Decoding also converts to the context's sample rate.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await context.decodeAudioData(await recording.arrayBuffer());
  const samples = toMonoSamples(audio);
  if (samples.length < MIN_SPEECH_SECONDS * SAMPLE_RATE) return null;
  return toBase64(new Uint8Array(samples.buffer));
}

/** An object URL for an MP3 from the server; revoke it when the line is gone. */
export function createSpeechUrl(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
}
