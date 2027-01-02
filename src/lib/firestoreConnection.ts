import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { db } from './firebase';
import { isOnline, subscribeToConnection } from './connection';

/**
 * Tells Firestore when the connection goes and comes back. Left to itself it tries a dead
 * connection over and over, waiting up to a minute between tries, so it could be that long
 * before it noticed the connection was back.
 */
export function keepFirestoreInformed() {
  let enabled = true;
  subscribeToConnection(() => {
    if (enabled === isOnline()) return;
    enabled = isOnline();
    (enabled ? enableNetwork(db) : disableNetwork(db)).catch((e) => {
      console.error('Failed to switch Firestore on or off:', e);
    });
  });
}
