import { userDb } from './userDb';
import { removeOwnAudio } from '../offlineAudio';
import { clearSavedExplanations } from '../savedExplanations';

/**
 * Clear all user data from this device (for logout or reset)
 */
export async function clearUserData(): Promise<void> {
  await userDb.userData.clear();
  await userDb.customCards.clear();
  await userDb.reviewCards.clear();
  clearSavedExplanations();
  await removeOwnAudio();
}
