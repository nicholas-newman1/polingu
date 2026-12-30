/**
 * A microphone for tests, in place of the browser APIs jsdom lacks: `getUserMedia`,
 * `MediaRecorder`, `OfflineAudioContext` and object URLs. Call `microphone.install()` in a
 * `beforeEach`.
 *
 * As in a browser, a recorder reports starting and stopping a moment after it is told to, and
 * stops by itself when its microphone goes away.
 */
import { vi } from 'vitest';

class FakeTrack {
  live = true;
  onStop?: () => void;

  stop() {
    this.live = false;
    this.onStop?.();
  }
}

class FakeStream {
  readonly track = new FakeTrack();
  getTracks = () => [this.track];
}

class FakeMediaRecorder {
  static isTypeSupported = (type: string) => microphone.formats.includes(type);

  state: 'inactive' | 'recording' = 'inactive';
  readonly mimeType: string;
  ondataavailable?: (event: { data: Blob }) => void;
  onstart?: () => void;
  onstop?: () => void;
  onerror?: () => void;

  constructor(stream: FakeStream, { mimeType = microphone.formats[0] }: MediaRecorderOptions = {}) {
    this.mimeType = mimeType;
    stream.track.onStop = () => {
      if (this.state === 'recording') this.stop();
    };
  }

  start() {
    this.state = 'recording';
    queueMicrotask(() => this.onstart?.());
  }

  stop() {
    if (this.state === 'inactive') throw new DOMException('Not recording', 'InvalidStateError');
    this.state = 'inactive';
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(['recording'], { type: this.mimeType }) });
      this.onstop?.();
    });
  }
}

const SAMPLE_RATE = 16_000;
const CHROME_FORMATS = ['audio/webm;codecs=opus'];

export const microphone = {
  streams: [] as FakeStream[],
  /** The error `getUserMedia` fails with, by name, e.g. NotAllowedError. */
  failure: null as string | null,
  /** While true, `getUserMedia` waits for `answerPrompt()`, as a permission prompt does. */
  asksFirst: false,
  waiting: [] as (() => void)[],
  /** The formats a recorder can make, starting with the browser's own choice. */
  formats: CHROME_FORMATS,
  /** What a recording holds once decoded, one array per channel, or null if it can't be. */
  channels: [] as Float32Array[] | null,
  /** The blobs that have an object URL, by URL. */
  objectUrls: new Map<string, Blob>(),

  /** Makes recordings last `seconds`. */
  records(seconds: number) {
    this.channels = [new Float32Array(Math.round(seconds * SAMPLE_RATE)).fill(0.5)];
  },

  /** Whether any microphone is still on. */
  isOn: () => microphone.streams.some(({ track }) => track.live),

  answerPrompt() {
    this.waiting.splice(0).forEach((answer) => answer());
  },

  unplug() {
    this.streams.forEach(({ track }) => track.stop());
  },

  install() {
    this.streams = [];
    this.failure = null;
    this.asksFirst = false;
    this.waiting = [];
    this.formats = CHROME_FORMATS;
    this.objectUrls.clear();
    this.records(2);

    const getUserMedia = async () => {
      if (microphone.asksFirst) {
        await new Promise<void>((resolve) => microphone.waiting.push(resolve));
      }
      if (microphone.failure) throw new DOMException('No microphone', microphone.failure);
      const stream = new FakeStream();
      microphone.streams.push(stream);
      return stream;
    };
    Object.defineProperty(window.navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        readonly sampleRate: number;
        constructor(_channels: number, _length: number, sampleRate: number) {
          this.sampleRate = sampleRate;
        }
        async decodeAudioData() {
          const { channels } = microphone;
          if (!channels) throw new DOMException('Unable to decode audio data', 'EncodingError');
          return {
            sampleRate: this.sampleRate,
            numberOfChannels: channels.length,
            length: channels[0].length,
            getChannelData: (i: number) => channels[i],
          };
        }
      }
    );

    let urls = 0;
    URL.createObjectURL = (blob: Blob) => {
      const url = `blob:test/${++urls}`;
      microphone.objectUrls.set(url, blob);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      microphone.objectUrls.delete(url);
    };
  },
};
