import { useSyncExternalStore } from 'react';
import { getAudioDownload, subscribeToAudioDownload } from '../lib/offlineAudio';

/** The download of the cards' audio, as it goes on. */
export function useAudioDownload() {
  return useSyncExternalStore(subscribeToAudioDownload, getAudioDownload);
}
