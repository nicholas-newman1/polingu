import { useCallback } from 'react';
import { useConfirm } from './useConfirm';
import { useSnackbar } from '../contexts/SnackbarContext';
import { isOnline } from '../lib/connection';
import { syncPendingChanges } from '../lib/offlineDb/syncPending';
import { countPendingChanges } from '../lib/offlineDb/userDataWrapper';
import { countOf } from '../lib/utils/countOf';

/**
 * Signing out clears the learner's data from this device, so anything that hasn't reached
 * their account would be lost. `confirmSignOut()` sends it first, and resolves to false if it
 * couldn't all be sent and they would rather stay signed in. Offline it always asks, as there
 * is no signing back in without a connection.
 */
export function useConfirmSignOut() {
  const { confirm, confirmDialog } = useConfirm();
  const { showSnackbar } = useSnackbar();

  const confirmSignOut = useCallback(async (): Promise<boolean> => {
    if (isOnline() && (await countPendingChanges()) > 0) {
      showSnackbar('Saving your changes before signing out...', 'info');
      await syncPendingChanges().catch((e) => {
        console.error('Failed to send changes before signing out:', e);
      });
    }
    const unsent = await countPendingChanges();
    const offline = !isOnline();
    if (!unsent && !offline) return true;

    return confirm({
      title: unsent ? 'Sign out and lose changes?' : 'Sign out while offline?',
      message: [
        unsent > 0 &&
          `${countOf(unsent, 'change')} on this device ${unsent === 1 ? "hasn't" : "haven't"} reached your account yet, and will be lost.`,
        offline && "You can't sign in again until you're back online.",
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: 'Sign out',
      cancelLabel: 'Stay signed in',
    });
  }, [confirm, showSnackbar]);

  return { confirmSignOut, confirmDialog };
}
