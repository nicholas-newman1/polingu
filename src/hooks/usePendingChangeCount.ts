import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { countPendingChanges } from '../lib/offlineDb/userDataWrapper';

/** How many of the learner's changes are only on this device so far. */
export function usePendingChangeCount(): number {
  const [count, setCount] = useState(0);

  // Counted straight from IndexedDB, so it follows every save, sync and sign-out.
  useEffect(() => {
    const subscription = liveQuery(countPendingChanges).subscribe({
      next: setCount,
      error: (e) => console.error('Failed to count pending changes:', e),
    });
    return () => subscription.unsubscribe();
  }, []);

  return count;
}
