/**
 * Whether the app can reach the internet.
 *
 * `navigator.onLine` can only be trusted when it says no. Behind a VPN, a Wi-Fi sign-in page or
 * a signal too weak to carry anything it stays true, as the device is still attached to
 * something. So the app also asks its own host: when it starts or is reopened, when a request
 * fails or is slow, and then every few seconds until there is an answer.
 */
const CHECK_URL = '/index.html';
const CHECK_TIMEOUT_MS = 6_000;
/** How long after each failed check to try again; the last one repeats. */
const RECHECK_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
/** How long to wait before asking a second time, when the first request was refused outright. */
const RETRY_DELAY_MS = 1_000;
/** A request still unanswered after this long is reason to check, and again each time it passes. */
const SLOW_REQUEST_MS = 4_000;

// Believed until the first check, so the app doesn't start out looking offline.
let reachable = true;
let failedChecks = 0;
let checking: Promise<boolean> | null = null;
let recheckTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export function isOnline(): boolean {
  return navigator.onLine && reachable;
}

/** Calls `onChange` whenever isOnline() may have changed. */
export function subscribeToConnection(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function setReachable(next: boolean) {
  reachable = next;
  for (const listener of [...listeners]) listener();
}

/**
 * Any answer will do, even an error page: over HTTPS only the real host can give one. A request
 * can fail at once on a working connection, as when a phone wakes up, so `retry` tries again.
 */
async function hostAnswers(retry: boolean): Promise<boolean> {
  try {
    await fetch(CHECK_URL, {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    return true;
  } catch (error) {
    if (!retry || (error as Error).name === 'TimeoutError') return false;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return hostAnswers(false);
  }
}

async function check(): Promise<boolean> {
  clearTimeout(recheckTimer);
  const answered = await hostAnswers(reachable);
  if (answered) {
    failedChecks = 0;
  } else if (navigator.onLine) {
    const delay = RECHECK_DELAYS_MS[Math.min(failedChecks, RECHECK_DELAYS_MS.length - 1)];
    failedChecks += 1;
    recheckTimer = setTimeout(() => void checkConnection(), delay);
  }
  setReachable(answered);
  return isOnline();
}

/** Finds out whether there is a connection now. Calls made while a check runs share its answer. */
export function checkConnection(): Promise<boolean> {
  if (!navigator.onLine) return Promise.resolve(false);
  checking ??= check().finally(() => {
    checking = null;
  });
  return checking;
}

window.addEventListener('offline', () => setReachable(false));
window.addEventListener('online', () => void checkConnection());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkConnection();
});

/** Something that needs the internet was asked for without it. */
export class OfflineError extends Error {
  constructor(options?: ErrorOptions) {
    super("You're offline. Connect, then try again.", options);
    this.name = 'OfflineError';
  }
}

/**
 * The answer to `send()`, or an OfflineError as soon as it is known that none will come: at
 * once while offline, and otherwise when the connection turns out to be gone. Without this, a
 * request on a dead connection can wait for minutes, and a Firestore write for ever.
 */
export async function overConnection<T>(send: () => Promise<T>): Promise<T> {
  if (!isOnline()) throw new OfflineError();

  let stopWatching = () => {};
  const connectionLost = new Promise<never>((_, reject) => {
    const unsubscribe = subscribeToConnection(() => {
      if (!isOnline()) reject(new OfflineError());
    });
    const timer = setInterval(() => void checkConnection(), SLOW_REQUEST_MS);
    stopWatching = () => {
      unsubscribe();
      clearInterval(timer);
    };
  });

  try {
    return await Promise.race([send(), connectionLost]);
  } catch (error) {
    if (error instanceof OfflineError || (await checkConnection())) throw error;
    throw new OfflineError({ cause: error });
  } finally {
    stopWatching();
  }
}

/** What to tell the learner about `error`: that they're offline if that's why, else `fallback`. */
export function describeFailure(error: unknown, fallback: string): string {
  return error instanceof OfflineError ? error.message : fallback;
}

/** Codes Firebase gives when it couldn't reach the server, as opposed to being refused by it. */
const UNREACHED_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'auth/network-request-failed',
]);

/** Whether `error` says nothing against the request itself, so the same one may work later. */
export function isConnectionError(error: unknown): boolean {
  if (error instanceof OfflineError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && UNREACHED_CODES.has(code);
}

/**
 * Sends a change this device has already kept. Without a connection it resolves all the same:
 * the change stays queued here for the next sync. It rejects only if the server refuses it.
 * Resolves to whether `send` was called, so that Firestore has the change and may yet send it.
 */
export async function sendOrLeaveQueued(send: () => Promise<void>): Promise<boolean> {
  let called = false;
  try {
    await overConnection(() => {
      called = true;
      return send();
    });
  } catch (error) {
    if (!isConnectionError(error)) throw error;
  }
  return called;
}
