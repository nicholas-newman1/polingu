import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  downloadAudio,
  getAudioDownload,
  getSavedAudio,
  isAudioSaved,
  rememberAudioChoice,
  removeOwnAudio,
  removeSavedAudio,
  shouldKeepAudio,
  subscribeToAudioDownload,
} from '../../src/lib/offlineAudio';
import { checkConnection } from '../../src/lib/connection';
import { formatBytes } from '../../src/lib/utils/formatBytes';
import { host } from '../fakes/host';

/** In-memory Cache API: `cache.add(url)` "downloads" what `onAdd` lets through. */
class FakeCache {
  /** How many bytes each file in the cache holds, by URL. */
  readonly files = new Map<string, number>();
  readonly downloaded: string[] = [];
  onAdd: (url: string) => void | Promise<void> = () => {};

  async match(url: string) {
    return this.files.has(url) ? new Response(new Uint8Array(this.files.get(url)!)) : undefined;
  }
  async matchAll() {
    return [...this.files.values()].map((size) => new Response(new Uint8Array(size)));
  }
  async add(url: string) {
    await this.onAdd(url);
    this.downloaded.push(url);
    this.files.set(url, 10);
  }
  async delete(url: string) {
    return this.files.delete(url);
  }
  async keys() {
    return [...this.files.keys()].map((url) => ({ url }));
  }
}

class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();
  get(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    return this.stores.get(name)!;
  }
  open = async (name: string) => this.get(name);
  delete = async (name: string) => this.stores.delete(name);
}

const BUCKET = 'https://storage.googleapis.com/bucket/audio';
const A = `${BUCKET}/a.mp3`;
const B = `${BUCKET}/b.mp3`;
const C = `${BUCKET}/c.mp3`;
const OWN = 'https://firebasestorage.googleapis.com/v0/b/x/o/users%2Fu%2Fcards%2F1.mp3?token=t';

let caches: FakeCacheStorage;
const audioCache = () => caches.get('polingu-audio');
const saved = () => [...audioCache().files.keys()].sort();

beforeEach(async () => {
  caches = new FakeCacheStorage();
  vi.stubGlobal('caches', caches);
  await removeSavedAudio();
});

describe('downloading audio for offline use', () => {
  test('stores each clip once, and tells how far it is', async () => {
    const reports: string[] = [];
    const unsubscribe = subscribeToAudioDownload(() => {
      const { isRunning, saved, total } = getAudioDownload();
      reports.push(`${saved}/${total} ${isRunning ? 'running' : 'done'}`);
    });
    await downloadAudio([A, B, A]);
    unsubscribe();

    expect(audioCache().downloaded.sort()).toEqual([A, B]);
    expect(reports[0]).toBe('0/2 running');
    expect(reports.at(-1)).toBe('2/2 done');
  });

  test('downloads only the clips that are missing', async () => {
    await downloadAudio([A, B]);
    await downloadAudio([A, B, C]);
    expect(audioCache().downloaded).toEqual([A, B, C]);
  });

  test('a clip that fails is counted and the rest still download', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    audioCache().onAdd = (url) => {
      if (url === A) throw new TypeError('Request failed');
    };
    await downloadAudio([A, B]);
    expect(saved()).toEqual([B]);
    expect(getAudioDownload()).toMatchObject({ isRunning: false, saved: 1, total: 2, failed: 1 });
  });

  test('a clip replaces the earlier version of itself', async () => {
    await downloadAudio([`${A}?v=1`, B]);
    await downloadAudio([`${A}?v=2`, B]);
    expect(saved()).toEqual([`${A}?v=2`, B]);
  });

  test('stops without counting failures when the connection goes, and goes on later', async () => {
    const urls = Array.from({ length: 30 }, (_, i) => `${BUCKET}/${i}.mp3`);
    audioCache().onAdd = () => {
      if (audioCache().files.size < 10) return;
      host.answers = false;
      throw new TypeError('Failed to fetch');
    };
    await downloadAudio(urls);
    expect(getAudioDownload()).toMatchObject({ isRunning: false, failed: 0 });
    expect(saved().length).toBeLessThan(30);

    await downloadAudio(urls);
    expect(saved().length).toBeLessThan(30);

    host.answers = true;
    await checkConnection();
    audioCache().onAdd = () => {};
    await downloadAudio(urls);
    expect(saved()).toHaveLength(30);
  });

  test('stops when the device has no more room, and then no longer tries by itself', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {} } });
    expect(shouldKeepAudio(true)).toBe(true);
    audioCache().onAdd = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    await downloadAudio([A, B]);
    expect(getAudioDownload()).toMatchObject({ isRunning: false, isFull: true, failed: 0 });
    expect(shouldKeepAudio(true)).toBe(false);
  });

  test('clearing while it runs leaves nothing behind', async () => {
    let arrive!: () => void;
    audioCache().onAdd = () => new Promise((resolve) => (arrive = resolve));
    const downloading = downloadAudio([A]);
    await vi.waitFor(() => expect(arrive).toBeTypeOf('function'));
    const clearing = removeSavedAudio();
    arrive();
    await Promise.all([downloading, clearing]);
    expect(caches.stores.has('polingu-audio')).toBe(false);
    expect(getAudioDownload()).toMatchObject({ isRunning: false, saved: 0 });
  });
});

describe('what is on the device', () => {
  test('counts the wanted clips, and the size of all of them', async () => {
    audioCache().files.set(A, 1500).set(B, 2500);
    caches.get('workbox-precache').files.set('https://app.test/index.html', 700);
    expect(await getSavedAudio([A, C])).toEqual({ count: 1, bytes: 4000 });
    expect(await isAudioSaved(A)).toBe(true);
    expect(await isAudioSaved(C)).toBe(false);
  });

  test('is nothing when the browser has no Cache API', async () => {
    vi.stubGlobal('caches', undefined);
    expect(await getSavedAudio([A])).toEqual({ count: 0, bytes: 0 });
    expect(await isAudioSaved(A)).toBe(false);
  });

  test('clearing removes the audio and leaves the app’s other offline files alone', async () => {
    caches.get('workbox-precache').files.set('https://app.test/index.html', 700);
    await downloadAudio([A]);
    await removeSavedAudio();
    expect([...caches.stores.keys()]).toEqual(['workbox-precache']);
  });

  test('signing out removes only the audio of the learner’s own cards', async () => {
    await downloadAudio([A, OWN]);
    await removeOwnAudio();
    expect(saved()).toEqual([A]);
  });
});

describe('downloading without being asked', () => {
  interface Device {
    signedIn?: boolean;
    phone?: boolean;
    connection?: { type?: string; saveData?: boolean };
    serviceWorker?: boolean;
  }
  function keepsAudioOn({ signedIn = true, phone, connection, serviceWorker = true }: Device) {
    vi.stubGlobal('matchMedia', () => ({ matches: !!phone }));
    vi.stubGlobal('navigator', {
      connection,
      serviceWorker: { controller: serviceWorker ? {} : null },
    });
    return shouldKeepAudio(signedIn);
  }

  test.each<[string, Device, boolean]>([
    ['a computer', {}, true],
    ['a phone on Wi-Fi', { phone: true, connection: { type: 'wifi' } }, true],
    ['a phone on mobile data', { phone: true, connection: { type: 'cellular' } }, false],
    ['a phone that does not say', { phone: true }, false],
    ['a phone behind a VPN', { phone: true, connection: { type: 'unknown' } }, false],
    ['a device saving data', { connection: { saveData: true } }, false],
    ['a guest’s computer', { signedIn: false }, false],
    ['a browser without the service worker', { serviceWorker: false }, false],
  ])('on %s', (_, device, expected) => {
    expect(keepsAudioOn(device)).toBe(expected);
  });

  test('once asked for, goes on wherever it isn’t known to be mobile data', () => {
    rememberAudioChoice('on');
    expect(keepsAudioOn({ phone: true })).toBe(true);
    expect(keepsAudioOn({ phone: true, connection: { type: 'cellular' } })).toBe(false);
  });

  test('once cleared, stays off until asked for again', () => {
    rememberAudioChoice('off');
    expect(keepsAudioOn({})).toBe(false);
  });
});

describe('formatting a size', () => {
  test.each([
    [0, '0 B'],
    [1, '1 B'],
    [512, '512 B'],
    [1024, '1.0 KB'],
    [1536, '1.5 KB'],
    [1024 * 1024, '1.0 MB'],
    [3.25 * 1024 * 1024, '3.3 MB'],
    [1.2 * 1024 * 1024 * 1024, '1.20 GB'],
  ])('%d bytes reads as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
