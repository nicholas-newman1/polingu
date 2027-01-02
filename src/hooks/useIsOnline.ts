import { useSyncExternalStore } from 'react';
import { isOnline, subscribeToConnection } from '../lib/connection';

/** Whether the app can reach the internet (src/lib/connection.ts). */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeToConnection, isOnline);
}
