import { beforeEach, describe, expect, test } from 'vitest';
import { createSpeechUrl, encodeSpeech, MAX_SPEECH_SECONDS } from '../../src/lib/audio/speech';
import { microphone } from '../helpers/microphone';

const SAMPLE_RATE = 16_000;
const recording = () => new Blob(['recording']);

beforeEach(() => microphone.install());

/** The 16-bit little-endian samples in `base64`, as the server reads them. */
function samplesOf(base64: string | null): number[] {
  const bytes = Buffer.from(base64!, 'base64');
  return Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2));
}

/** Half a second of `start`, then silence. */
const channel = (...start: number[]) => {
  const samples = new Float32Array(SAMPLE_RATE / 2);
  samples.set(start);
  return samples;
};

describe('encoding a recording', () => {
  test('gives 16-bit samples at 16 kHz, so the length is two bytes a sample', async () => {
    microphone.channels = [channel(0, 0.5, -0.5, 1, -1)];
    const samples = samplesOf(await encodeSpeech(recording()));
    expect(samples).toHaveLength(SAMPLE_RATE / 2);
    expect(samples.slice(0, 6)).toEqual([0, 16384, -16383, 32767, -32767, 0]);
  });

  test('limits sound that is too loud instead of wrapping around', async () => {
    microphone.channels = [channel(1.8, -1.8)];
    expect(samplesOf(await encodeSpeech(recording())).slice(0, 2)).toEqual([32767, -32767]);
  });

  test('mixes a stereo microphone down to one channel', async () => {
    microphone.channels = [channel(1, 0.5), channel(0, 0.5)];
    expect(samplesOf(await encodeSpeech(recording())).slice(0, 2)).toEqual([16384, 16384]);
  });

  test('keeps to the longest turn the server takes', async () => {
    microphone.records(MAX_SPEECH_SECONDS + 1);
    expect(samplesOf(await encodeSpeech(recording()))).toHaveLength(
      MAX_SPEECH_SECONDS * SAMPLE_RATE
    );
  });

  test('gives nothing for a recording too short to hold a word', async () => {
    microphone.records(0.2);
    expect(await encodeSpeech(recording())).toBeNull();
    microphone.records(0.4);
    expect(await encodeSpeech(recording())).not.toBeNull();
  });

  test('rejects when the browser cannot read the recording', async () => {
    microphone.channels = null;
    await expect(encodeSpeech(recording())).rejects.toThrow();
  });
});

test('an MP3 from the server becomes a clip the page can play', () => {
  const url = createSpeechUrl(Buffer.from([0xff, 0xf3, 0x00, 0x80]).toString('base64'));
  const clip = microphone.objectUrls.get(url)!;
  expect(clip.type).toBe('audio/mpeg');
  expect(clip.size).toBe(4);
});
