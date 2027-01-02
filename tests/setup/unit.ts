import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { signOutFakeUser } from '../fakes/firebase';
import { answerHostCheck, host, isHostCheck } from '../fakes/host';
import { checkConnection } from '../../src/lib/connection';

// Never let a unit test reach the production Firebase project.
vi.mock('../../src/lib/firebase', () => import('../fakes/firebase'));
// The app tree imports the reader, and pdf.js's browser build warns when it loads in Node.
vi.mock('pdfjs-dist', () => import('../ui/content/support/pdfjs'));

beforeEach(async () => {
  // Fail loudly on any network call a test did not stub itself
  // (vi.stubGlobal('fetch', ...) in the test overrides this).
  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    if (isHostCheck(input, init)) return answerHostCheck();
    throw new Error(`Unmocked fetch in a unit test: ${String(input)}`);
  });
  // The app keeps what it found out about the connection, so a test that ended offline would
  // leave the next one offline too.
  host.answers = true;
  await checkConnection();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  signOutFakeUser();
  localStorage.clear();
});
