import { callable } from './callable';
import { OfflineError } from './connection';
import { functions } from './firebase';

/** Admin only: deletes the learner with this email or uid, and everything stored for them. */
export async function deleteAccountFor(account: string): Promise<void> {
  await callable<{ account: string }, { uid: string }>(functions, 'deleteAccount')({ account });
}

/** Admin only: saves a JSON copy of everything stored for the learner as a download. */
export async function downloadAccountDataFor(account: string): Promise<void> {
  const { data } = await callable<{ account: string }, { exportedAt: string; userId: string }>(
    functions,
    'exportAccountData'
  )({ account });

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `polingu-data-${data.userId}-${data.exportedAt.slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** The server's reason for a refusal the admin can act on, else `fallback`. */
export function accountErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof OfflineError) return error.message;
  const { code, message } = error as { code?: string; message?: string };
  const explained = [
    'functions/not-found',
    'functions/failed-precondition',
    'functions/invalid-argument',
  ];
  return code && explained.includes(code) && message ? message : fallback;
}
