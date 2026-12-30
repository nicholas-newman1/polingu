import { beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRecorder } from '../../src/hooks/useRecorder';
import { MAX_SPEECH_SECONDS } from '../../src/lib/audio/speech';
import { subscribeAudioModeEvent } from '../../src/lib/audio/audioModeBus';
import { microphone } from '../helpers/microphone';

beforeEach(() => {
  microphone.install();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
});

function renderRecorder() {
  const onRecorded = vi.fn();
  const { result, unmount } = renderHook(() => useRecorder(onRecorded));
  const does = (action: 'start' | 'stop' | 'cancel') => act(async () => result.current[action]());
  return { recorder: () => result.current, does, onRecorded, unmount };
}

const elapse = (seconds: number) => act(async () => vi.advanceTimersByTime(seconds * 1000));

describe('recording', () => {
  test('hands over what was said when stopped, and turns the microphone off', async () => {
    const { recorder, does, onRecorded } = renderRecorder();
    expect(recorder().status).toBe('idle');

    await does('start');
    expect(recorder().status).toBe('recording');
    expect(microphone.isOn()).toBe(true);
    await elapse(4);
    expect(recorder().seconds).toBe(4);

    await does('stop');
    expect(onRecorded).toHaveBeenCalledOnce();
    expect(onRecorded.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(onRecorded.mock.calls[0][0].size).toBeGreaterThan(0);
    expect(recorder()).toMatchObject({ status: 'idle', seconds: 0, error: null });
    expect(microphone.isOn()).toBe(false);
  });

  test.each([
    ['WebM where the browser can make it', ['audio/mp4', 'audio/webm;codecs=opus'], 'audio/webm'],
    ["the browser's own format elsewhere", ['audio/mp4'], 'audio/mp4'],
  ])('records %s', async (_case, formats, type) => {
    microphone.formats = formats;
    const { does, onRecorded } = renderRecorder();
    await does('start');
    await does('stop');
    expect(onRecorded.mock.calls[0][0].type).toContain(type);
  });

  test('is only "recording" once the microphone is really on', async () => {
    microphone.asksFirst = true;
    const { recorder, does } = renderRecorder();

    await does('start');
    expect(recorder().status).toBe('starting');

    await act(async () => microphone.answerPrompt());
    expect(recorder().status).toBe('recording');
  });

  test('pauses the audio player and the listening session', async () => {
    const pausePlayer = vi.fn();
    const pauseListening = vi.fn();
    const unsubscribe = [
      subscribeAudioModeEvent('listening-started', pausePlayer),
      subscribeAudioModeEvent('audio-started', pauseListening),
    ];
    await renderRecorder().does('start');
    unsubscribe.forEach((stop) => stop());

    expect(pausePlayer).toHaveBeenCalled();
    expect(pauseListening).toHaveBeenCalled();
  });

  test('stops by itself at the longest turn, and hands over what was said', async () => {
    const { recorder, does, onRecorded } = renderRecorder();
    await does('start');

    await elapse(MAX_SPEECH_SECONDS - 1);
    expect(recorder().status).toBe('recording');
    await elapse(1);
    expect(recorder().status).toBe('idle');
    expect(onRecorded).toHaveBeenCalledOnce();
  });

  test('stopping twice hands the recording over once', async () => {
    const { recorder, onRecorded, does } = renderRecorder();
    await does('start');
    await act(async () => {
      recorder().stop();
      recorder().stop();
    });
    expect(onRecorded).toHaveBeenCalledOnce();
  });

  test('starting twice opens one microphone', async () => {
    const { recorder } = renderRecorder();
    await act(async () => {
      recorder().start();
      recorder().start();
    });
    expect(microphone.streams).toHaveLength(1);
  });
});

describe('dropping a recording', () => {
  test('cancelling hands nothing over and turns the microphone off', async () => {
    const { recorder, does, onRecorded } = renderRecorder();
    await does('start');
    await does('cancel');

    expect(recorder()).toMatchObject({ status: 'idle', error: null });
    expect(microphone.isOn()).toBe(false);
    expect(onRecorded).not.toHaveBeenCalled();
  });

  test('stopping during the permission prompt records nothing when it is answered', async () => {
    microphone.asksFirst = true;
    const { recorder, does, onRecorded } = renderRecorder();
    await does('start');
    await does('stop');
    expect(recorder().status).toBe('idle');

    await act(async () => microphone.answerPrompt());
    expect(recorder().status).toBe('idle');
    expect(microphone.isOn()).toBe(false);
    expect(onRecorded).not.toHaveBeenCalled();
  });

  test('leaving the page turns the microphone off, even one still being opened', async () => {
    const recording = renderRecorder();
    await recording.does('start');
    recording.unmount();
    expect(microphone.isOn()).toBe(false);

    microphone.asksFirst = true;
    const opening = renderRecorder();
    await opening.does('start');
    opening.unmount();
    await act(async () => microphone.answerPrompt());
    expect(microphone.isOn()).toBe(false);

    expect(recording.onRecorded).not.toHaveBeenCalled();
    expect(opening.onRecorded).not.toHaveBeenCalled();
  });

  test('a recording started after a dropped one is not mixed up with it', async () => {
    microphone.asksFirst = true;
    const { recorder, does, onRecorded } = renderRecorder();
    await does('start');
    await does('cancel');
    await does('start');
    await act(async () => microphone.answerPrompt());

    expect(recorder().status).toBe('recording');
    expect(microphone.streams.filter(({ track }) => track.live)).toHaveLength(1);
    await does('stop');
    expect(onRecorded).toHaveBeenCalledOnce();
  });
});

describe('when it goes wrong', () => {
  test.each([
    ['NotAllowedError', /blocked/],
    ['NotFoundError', /No microphone was found/],
    ['NotReadableError', /Close other apps/],
  ])('%s says what to do, and trying again works', async (name, message) => {
    const { recorder, does } = renderRecorder();
    microphone.failure = name;
    await does('start');
    expect(recorder()).toMatchObject({ status: 'idle', error: expect.stringMatching(message) });

    microphone.failure = null;
    await does('start');
    expect(recorder()).toMatchObject({ status: 'recording', error: null });
  });

  test('a browser that cannot record says so', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const { recorder, does } = renderRecorder();
    await does('start');
    expect(recorder()).toMatchObject({ status: 'idle', error: expect.stringMatching(/can't/) });
  });

  test('a microphone that goes away mid-sentence is reported, not handed over', async () => {
    const { recorder, does, onRecorded } = renderRecorder();
    await does('start');
    await act(async () => microphone.unplug());

    expect(recorder()).toMatchObject({
      status: 'idle',
      error: expect.stringMatching(/disconnected/),
    });
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
