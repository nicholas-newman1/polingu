import { HttpsError, type CallableRequest } from 'firebase-functions/https';

/**
 * Where a learner's data lives, for the admin tools that export or delete an account on
 * request. tests/accountCoverage.test.ts checks every user path in firestore.rules and
 * storage.rules against these, so a new place for user data has to be added here.
 */

/** Storage folders holding a learner's files: uploads, generated audio and books. */
export const userFilePrefixes = (userId: string) => [
  `books/users/${userId}/`,
  `audio/users/${userId}/`,
];

/** Top-level collections whose document id is a learner's uid (outside users/{uid}). */
export const USER_KEYED_COLLECTIONS = ['userRateLimits'];

/**
 * Subcollections below documents of a users/{uid} collection: books/{bookId}/chapters.
 * Deleting covers any depth; exporting reads only the levels listed here.
 */
export const NESTED_USER_COLLECTIONS: Record<string, string[]> = { books: ['chapters'] };

export interface AccountRequest {
  /** The learner's email address, or their uid. */
  account: string;
}

export interface ResolvedAccount {
  uid: string;
  email: string | null;
  admin: boolean;
}

function isUserNotFound(error: unknown): boolean {
  return (error as { code?: string }).code === 'auth/user-not-found';
}

/**
 * Checks the caller is an admin and finds the account named in the request. An uid whose
 * sign-in is already gone still resolves, so a deletion that stopped part-way can be
 * finished; an unknown email can't.
 */
export async function resolveAccountRequest(
  request: CallableRequest<AccountRequest>
): Promise<ResolvedAccount> {
  if (!request.auth?.token.admin) {
    throw new HttpsError('permission-denied', 'Admin only.');
  }

  const account = typeof request.data?.account === 'string' ? request.data.account.trim() : '';
  if (!account || account.length > 320 || account.includes('/')) {
    throw new HttpsError('invalid-argument', 'An email address or user ID is required.');
  }

  const { getAuth } = await import('firebase-admin/auth');
  try {
    const user = account.includes('@')
      ? await getAuth().getUserByEmail(account)
      : await getAuth().getUser(account);
    return { uid: user.uid, email: user.email ?? null, admin: !!user.customClaims?.admin };
  } catch (error) {
    if (!isUserNotFound(error)) throw error;
    if (account.includes('@')) throw new HttpsError('not-found', `No account for ${account}.`);
    return { uid: account, email: null, admin: false };
  }
}
