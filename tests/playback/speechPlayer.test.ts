/** useSpeechPlayer: the short clips of a conversation, and a learner's own recordings. */
import { describe, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSpeechPlayer } from '../../src/hooks/useSpeechPlayer';
import { subscribeAudioModeEvent } from '../../src/lib/audio/audioModeBus';
import { media } from './support/media';

media.setup();

const FIRST = 'blob:test/first';
const SECOND = 'blob:test/second';

function renderPlayer(initialRate = 1) {
  const { result, rerender, unmount } = renderHook((rate: number) => useSpeechPlayer(rate), {
    initialProps: initialRate,
  });
  return {
    playingUrl: () => result.current.playingUrl,
    play: (url: string) => act(async () => result.current.play(url)),
    stop: () => act(async () => result.current.stop()),
    setRate: (rate: number) => rerender(rate),
    unmount,
  };
}

const playingSource = () => media.onlyPlaying().getAttribute('src');

describe('playing clips', () => {
  test('plays a clip to its end, then lets go of it so other sound can come back', async () => {
    const player = renderPlayer();
    await player.play(FIRST);
    expect(player.playingUrl()).toBe(FIRST);
    const element = media.onlyPlaying();
    expect(element.getAttribute('src')).toBe(FIRST);

    media.finish(element);
    expect(player.playingUrl()).toBeNull();
    expect(element.hasAttribute('src')).toBe(false);
  });

  test('a new clip takes over from the one playing, on the same element', async () => {
    const player = renderPlayer();
    await player.play(FIRST);
    await player.play(SECOND);
    expect(playingSource()).toBe(SECOND);
    expect(player.playingUrl()).toBe(SECOND);
    expect(new Set(media.playCalls).size).toBe(1);
  });

  test('stopping ends the clip, and it can be played again from the start', async () => {
    const player = renderPlayer();
    await player.play(FIRST);
    await player.stop();
    expect(player.playingUrl()).toBeNull();
    expect(media.playing()).toHaveLength(0);

    await player.play(FIRST);
    expect(playingSource()).toBe(FIRST);
  });

  test('leaving the page stops it', async () => {
    const player = renderPlayer();
    await player.play(FIRST);
    player.unmount();
    expect(media.playing()).toHaveLength(0);
  });

  test('pauses the audio player and the listening session', async () => {
    const paused = vi.fn();
    const unsubscribe = [
      subscribeAudioModeEvent('audio-started', paused),
      subscribeAudioModeEvent('listening-started', paused),
    ];
    await renderPlayer().play(FIRST);
    unsubscribe.forEach((stop) => stop());
    expect(paused).toHaveBeenCalledTimes(2);
  });

  test('a browser that refuses to start by itself leaves the clip ready to be tapped', async () => {
    const player = renderPlayer();
    media.blockPlay = true;
    await player.play(FIRST);
    expect(player.playingUrl()).toBeNull();

    media.blockPlay = false;
    await player.play(FIRST);
    expect(player.playingUrl()).toBe(FIRST);
  });
});

describe('speed', () => {
  test('applies to every clip, and to the one playing when it changes', async () => {
    const player = renderPlayer(0.7);
    await player.play(FIRST);
    expect(media.onlyPlaying().playbackRate).toBe(0.7);

    player.setRate(0.85);
    expect(media.onlyPlaying().playbackRate).toBe(0.85);
    await player.play(SECOND);
    expect(media.onlyPlaying().playbackRate).toBe(0.85);
  });
});
