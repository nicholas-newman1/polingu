import { useEffect } from 'react';
import { useAuthContext } from '../contexts/AuthContext';
import { useCardAudioUrls } from '../hooks/useCardAudioUrls';
import { useIsOnline } from '../hooks/useIsOnline';
import { useReviewDataLoading } from '../hooks/useReviewData';
import { downloadAudio, shouldKeepAudio } from '../lib/offlineAudio';

/** Leaves the connection to the page the learner opened first. */
const AUDIO_DELAY_MS = 10_000;

/**
 * Gets the device ready for studying offline: asks the browser not to clear what the app keeps
 * here when space runs low, and downloads the cards' audio in the background. Shows nothing; it
 * is a component so that only it renders again as the learner's cards change.
 */
export function OfflineDataKeeper() {
  const isSignedIn = !!useAuthContext().user;
  const isOnline = useIsOnline();
  const loading = useReviewDataLoading();
  const urls = useCardAudioUrls();

  useEffect(() => {
    if (!isSignedIn) return;
    navigator.storage?.persist?.().catch((e) => {
      console.error('Failed to ask for lasting storage:', e);
    });
  }, [isSignedIn]);

  useEffect(() => {
    if (!isOnline || loading || urls.length === 0) return;
    const timer = setTimeout(() => {
      if (shouldKeepAudio(isSignedIn)) void downloadAudio(urls, { automatic: true });
    }, AUDIO_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isSignedIn, isOnline, loading, urls]);

  return null;
}
