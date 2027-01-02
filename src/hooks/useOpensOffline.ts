import { useEffect, useState } from 'react';
import { useIsOnline } from './useIsOnline';

/**
 * Tells which items can be opened now: all of them with a connection, and otherwise those on
 * this device, whose ids `getSavedIds` gives.
 */
export function useOpensOffline(getSavedIds: () => Promise<Set<string>>): (id: string) => boolean {
  const isOnline = useIsOnline();
  const [savedIds, setSavedIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (isOnline) return;
    let cancelled = false;
    getSavedIds().then(
      (ids) => {
        if (!cancelled) setSavedIds(ids);
      },
      (e) => console.error('Failed to list what is on this device:', e)
    );
    return () => {
      cancelled = true;
    };
  }, [isOnline, getSavedIds]);

  return (id) => isOnline || !savedIds || savedIds.has(id);
}
