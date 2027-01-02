import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  checkConnection,
  describeFailure,
  isOnline,
  OfflineError,
  overConnection,
  sendOrLeaveQueued,
  subscribeToConnection,
} from '../../src/lib/connection';
import { syncPendingChanges } from '../../src/lib/offlineDb/syncPending';
import {
  countPendingChanges,
  loadUserData,
  saveUserData,
} from '../../src/lib/offlineDb/userDataWrapper';
import { createCustomCollectionStorage } from '../../src/lib/storage/createCustomCollectionStorage';
import type { CustomVocabularyWord } from '../../src/types/vocabulary';
import { host } from '../fakes/host';
import { remote } from './support/fakeFirestore';
import { network, settle, setupSyncTests, signIn, userPath } from './support/harness';

vi.mock('firebase/firestore', () => import('./support/fakeFirestore'));

setupSyncTests();

const UID = 'learner-a';
const settingsPath = userPath(UID, 'data', 'appSettings');

/** Fakes the timers the connection checks use, and leaves IndexedDB its own. */
const fakeWaiting = () =>
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });

const unsubscribes: Array<() => void> = [];
afterEach(() => unsubscribes.splice(0).forEach((unsubscribe) => unsubscribe()));

describe('whether there is a connection', () => {
  test('the browser is believed when it says there is none', () => {
    expect(isOnline()).toBe(true);
    network.goOffline();
    expect(isOnline()).toBe(false);
  });

  test('a connection that carries nothing counts as none, until the app’s host answers', async () => {
    fakeWaiting();
    const heard: boolean[] = [];
    unsubscribes.push(subscribeToConnection(() => heard.push(isOnline())));

    network.goDead();
    expect(await checkConnection()).toBe(false);
    expect(isOnline()).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isOnline()).toBe(false);

    host.answers = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isOnline()).toBe(true);
    expect(heard).toEqual([false, false, true]);
  });

  test('one request that fails at once is not taken for a lost connection', async () => {
    fakeWaiting();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue(new Response())
    );
    const checking = checkConnection();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await checking).toBe(true);
    expect(isOnline()).toBe(true);
  });

  test('coming back to the browser counts only once the host answers', async () => {
    network.goOffline();
    window.dispatchEvent(new Event('offline'));
    network.goDead();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(isOnline()).toBe(false);

    await network.reconnect();
    expect(isOnline()).toBe(true);
  });
});

describe('a request over the connection', () => {
  const unanswered = () => new Promise<never>(() => {});

  test('is not sent while offline', async () => {
    network.goOffline();
    const send = vi.fn(unanswered);
    await expect(overConnection(send)).rejects.toThrow(OfflineError);
    expect(send).not.toHaveBeenCalled();
  });

  test('is given up within seconds on a connection that carries nothing', async () => {
    fakeWaiting();
    network.goDead();
    const outcome = overConnection(unanswered).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await outcome).toBeInstanceOf(OfflineError);
  });

  test('may take as long as it needs while the connection works', async () => {
    fakeWaiting();
    let answer!: (value: string) => void;
    const outcome = overConnection(() => new Promise<string>((resolve) => (answer = resolve)));
    await vi.advanceTimersByTimeAsync(60_000);
    answer('done');
    expect(await outcome).toBe('done');
  });

  test('that the server refuses fails with its reason', async () => {
    const refusal = new Error('Daily limit reached');
    await expect(overConnection(() => Promise.reject(refusal))).rejects.toBe(refusal);
    expect(describeFailure(refusal, 'Try again later.')).toBe('Try again later.');
  });

  test('that fails because the connection went says so', async () => {
    host.answers = false;
    const error = await overConnection(() => Promise.reject(new Error('internal'))).catch(
      (e: unknown) => e
    );
    expect(describeFailure(error, 'Try again later.')).toBe(
      "You're offline. Connect, then try again."
    );
  });

  test('for a change already kept here fails only if the server refuses it', async () => {
    const refusal = Object.assign(new Error('No'), { code: 'permission-denied' });
    await expect(sendOrLeaveQueued(() => Promise.reject(refusal))).rejects.toBe(refusal);
    await expect(sendOrLeaveQueued(() => Promise.resolve())).resolves.toBe(true);
    network.goOffline();
    await expect(sendOrLeaveQueued(() => Promise.reject(refusal))).resolves.toBe(false);
  });
});

describe('saving on a connection that carries nothing', () => {
  /** Saves settings while nothing is answered, and waits for the app to notice. */
  async function saveUnanswered(settings: object) {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const save = saveUserData('appSettings', settings);
    await vi.waitFor(() => expect(remote.callsTo('setDoc')).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(4_000);
    await save;
    vi.useRealTimers();
  }

  test('keeps the change here without an error, and sends the latest one later', async () => {
    signIn(UID);
    network.goDead();
    await saveUnanswered({ autoPlayAudio: true });
    // From then on a save no longer waits for an answer.
    await saveUserData('appSettings', { autoPlayAudio: false });

    expect(console.error).not.toHaveBeenCalled();
    expect(await countPendingChanges()).toBe(1);
    expect(await loadUserData('appSettings', null)).toEqual({ autoPlayAudio: false });
    expect(remote.get(settingsPath)).toBeUndefined();

    await network.reconnect();
    await syncPendingChanges();
    expect(remote.get(settingsPath)).toEqual({ autoPlayAudio: false });
    expect(await countPendingChanges()).toBe(0);
  });

  test('changes wait until Firestore has sent what it was given before', async () => {
    signIn(UID);
    network.goOffline();
    await saveUserData('appSettings', { autoPlayAudio: true });
    network.goOnline();

    let sent!: () => void;
    remote.ownQueue = new Promise((resolve) => (sent = resolve));
    const sync = syncPendingChanges();
    await settle();
    await settle();
    expect(remote.callsTo('setDoc')).toEqual([]);

    sent();
    await sync;
    expect(remote.callsTo('setDoc')).toHaveLength(1);
  });
});

describe('lists Firestore answers from its own copy', () => {
  test('do not replace the ones on this device', async () => {
    signIn(UID);
    const storage = createCustomCollectionStorage<CustomVocabularyWord>('customVocabulary');
    remote.seed(userPath(UID, 'customVocabulary', 'w1'), { id: 'w1', polish: 'kot' });
    const lists: CustomVocabularyWord[][] = [];
    unsubscribes.push(storage.subscribe((items) => lists.push(items)));
    await vi.waitFor(() => expect(lists.at(-1)).toHaveLength(1));

    remote.snapshotsFromCache = true;
    remote.remove(userPath(UID, 'customVocabulary', 'w1'));
    await settle();
    expect(lists.at(-1)).toHaveLength(1);

    remote.snapshotsFromCache = false;
    remote.notify(userPath(UID, 'customVocabulary'));
    await vi.waitFor(() => expect(lists.at(-1)).toHaveLength(0));
  });
});
