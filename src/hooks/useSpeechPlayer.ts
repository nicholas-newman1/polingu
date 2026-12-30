import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pauseOtherAudio } from '../lib/audio/audioModeBus';

export interface SpeechPlayer {
  /** The URL being played, if any. */
  playingUrl: string | null;
  /** Plays a clip from the start, in place of whatever was playing. */
  play: (url: string) => void;
  stop: () => void;
  /** Lets later clips start by themselves in Safari; call it while handling a tap. */
  unlock: () => void;
}

/** Lets go of the clip, so phones give audio focus back to music that was turned down for it. */
function unload(audio: HTMLAudioElement) {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

/**
 * Plays short clips one at a time at `rate`. It keeps one audio element throughout, as Safari
 * lets an element start by itself only once a tap has loaded or played something in it.
 */
export function useSpeechPlayer(rate = 1): SpeechPlayer {
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Counts the clips played, so that one that was replaced can't end the next.
  const clipRef = useRef(0);
  const rateRef = useRef(rate);

  useEffect(() => {
    rateRef.current = rate;
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  const stop = useCallback(() => {
    clipRef.current++;
    if (audioRef.current) unload(audioRef.current);
    setPlayingUrl(null);
  }, []);

  const unlock = useCallback(() => (audioRef.current ??= new Audio()).load(), []);

  const play = useCallback(
    (url: string) => {
      pauseOtherAudio();
      const audio = (audioRef.current ??= new Audio());
      const clip = ++clipRef.current;
      const finish = () => {
        if (clipRef.current === clip) stop();
      };
      audio.onended = finish;
      audio.onerror = finish;
      audio.src = url;
      // Loading a clip resets its speed to the default one.
      audio.defaultPlaybackRate = rateRef.current;
      audio.playbackRate = rateRef.current;
      setPlayingUrl(url);
      audio.play().catch(finish);
    },
    [stop]
  );

  useEffect(() => stop, [stop]);

  return useMemo(() => ({ playingUrl, play, stop, unlock }), [playingUrl, play, stop, unlock]);
}
