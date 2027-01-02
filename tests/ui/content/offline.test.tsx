/** What the whole app does without a connection, and when it comes back. */
import { describe, expect, test, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  accounts,
  quiesce,
  renderApp,
  setupUiTests,
  waitForReviewData,
  ADMIN,
  LEARNER,
} from './support/app';
import { book, seedBooks, seedCustom, serverItems, word } from './support/data';
import { remote } from './support/firestore';
import { findDialog, press, settle, type, waitForMenuToClose } from './support/ui';
import { network } from '../../sync/support/harness';
import { userDb } from '../../../src/lib/offlineDb/userDb';

vi.mock('firebase/firestore', () => import('./support/firestore'));
vi.mock('firebase/functions', () => import('./support/functions'));
vi.mock('firebase/storage', () => import('./support/storage'));
vi.mock('firebase/auth', () => import('./support/auth'));

setupUiTests();

const UID = LEARNER.uid;
const serverWords = () => Object.values(serverItems(UID, 'customVocabulary'));
const cloud = () => screen.queryByRole('button', { name: "You're offline" });

function goOffline() {
  act(() => {
    network.goOffline();
    window.dispatchEvent(new Event('offline'));
  });
}

async function goOnline() {
  await act(async () => {
    await network.reconnect();
    window.dispatchEvent(new Event('online'));
  });
}

async function addWord(polish: string, english: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add Word' }));
  const dialog = await findDialog('Add New Word');
  type(within(dialog).getByRole('textbox', { name: 'Polish' }), polish);
  type(within(dialog).getByRole('textbox', { name: 'English' }), english);
  await press(within(dialog).getByRole('button', { name: 'Add Word' }));
}

async function openMyVocabulary() {
  const app = renderApp('/my-vocabulary');
  await screen.findByRole('heading', { name: 'My Vocabulary', level: 5 });
  await waitForReviewData();
  await act(quiesce);
  return app;
}

describe('the cloud in the header', () => {
  test('shows while offline, and says what is waiting to be saved', async () => {
    await openMyVocabulary();
    expect(cloud()).toBeNull();

    goOffline();
    await addWord('kot', 'cat');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(cloud()!);
    const details = await findDialog("You're offline");
    await waitFor(() =>
      expect(details).toHaveTextContent('1 change kept on this device, to be saved to your account')
    );
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.keyDown(details, { key: 'Escape' });
    await waitForMenuToClose();

    await goOnline();
    await waitFor(() => expect(serverWords()).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /offline|Saving to your account/ })).toBeNull()
    );
    expect(screen.getByText('kot')).toBeInTheDocument();
  });
});

describe('a connection that carries nothing', () => {
  test('is treated as offline within seconds, and nothing says that saving failed', async () => {
    await openMyVocabulary();
    network.goDead();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await addWord('kot', 'cat');
    await settle(50);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    vi.useRealTimers();

    await waitFor(() => expect(cloud()).toBeInTheDocument());
    await addWord('pies', 'dog');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('kot')).toBeInTheDocument();
    expect(screen.getByText('pies')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();

    await goOnline();
    await waitFor(() =>
      expect(
        serverWords()
          .map((w) => w.polish)
          .sort()
      ).toEqual(['kot', 'pies'])
    );
  });
});

describe('what needs a connection', () => {
  const translator = () => screen.getByRole('button', { name: 'Open translator' });

  test('is greyed out while offline, and comes back with the connection', async () => {
    renderApp('/dashboard');
    const conversation = await screen.findByRole('button', { name: /Conversation/ });
    expect(conversation).toBeEnabled();
    expect(translator()).toBeEnabled();

    goOffline();
    expect(conversation).toBeDisabled();
    expect(conversation).toHaveTextContent('Needs a connection');
    expect(screen.getByRole('button', { name: /Listening/ })).toBeEnabled();
    expect(translator()).toBeDisabled();
    fireEvent.mouseOver(translator().parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Needs a connection');

    await goOnline();
    expect(conversation).toBeEnabled();
    expect(translator()).toBeEnabled();
  });

  test('in the library is everything but the books already on this device', async () => {
    await seedBooks(UID, [book('b1', { title: 'Lalka' }), book('b2', { title: 'Quo Vadis' })]);
    await userDb.userData.put({
      key: '__book-text-b1',
      data: 'Pani Izabela weszła.',
      lastModified: 1,
      pendingSync: 0,
    });
    renderApp('/library');
    await screen.findByText('Lalka');
    const openButton = (title: string) => screen.getByText(title).closest('button')!;
    expect(openButton('Quo Vadis')).toBeEnabled();

    goOffline();
    await waitFor(() => expect(openButton('Quo Vadis')).toBeDisabled());
    expect(openButton('Quo Vadis')).toHaveTextContent('Needs a connection');
    expect(openButton('Lalka')).toBeEnabled();
    expect(openButton('Add Book')).toBeDisabled();

    fireEvent.click(screen.getAllByTestId('MoreVertIcon')[0].closest('button')!);
    for (const item of within(await screen.findByRole('menu')).getAllByRole('menuitem')) {
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent('Needs a connection');
    }
  });

  test('on an admin page is all of it, and an unsaved draft survives', async () => {
    renderApp('/admin/content/vocabulary', { account: ADMIN });
    const search = await screen.findByRole('textbox');
    type(search, 'kot');

    goOffline();
    expect(screen.getByText("You're offline. Admin tools need a connection.")).toBeInTheDocument();
    expect(search.closest('[inert]')).not.toBeNull();

    await goOnline();
    expect(search.closest('[inert]')).toBeNull();
    expect(search).toHaveValue('kot');
  });
});

test('an admin who opened the app offline gets the admin tools once connected', async () => {
  network.goOffline();
  renderApp('/dashboard', { account: ADMIN });
  await screen.findByText('Dashboard page');
  await settle();
  expect(screen.queryByRole('heading', { name: 'Admin' })).toBeNull();

  await goOnline();
  expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument();
});

describe('signing out', () => {
  async function pressSignOut() {
    fireEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
  }

  test('offline warns about the changes that would be lost, and can be called off', async () => {
    await openMyVocabulary();
    goOffline();
    await addWord('kot', 'cat');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await pressSignOut();
    const warning = await findDialog('Sign out and lose changes?');
    expect(warning).toHaveTextContent("1 change on this device hasn't reached your account yet");
    fireEvent.click(within(warning).getByRole('button', { name: 'Stay signed in' }));
    await settle();
    expect(accounts.current?.uid).toBe(UID);

    await goOnline();
    await waitFor(() => expect(serverWords()).toHaveLength(1));
  });

  test('offline with nothing to lose still asks, as signing in again needs a connection', async () => {
    await openMyVocabulary();
    goOffline();
    await pressSignOut();
    const warning = await findDialog('Sign out while offline?');
    fireEvent.click(within(warning).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(accounts.current).toBeNull());
  });

  test('online sends what is still waiting first, without asking', async () => {
    seedCustom(UID, 'customVocabulary', [word('w1', 'pies', 'dog')]);
    const app = await openMyVocabulary();
    network.goOffline(); // The app itself never hears of this one.
    await addWord('kot', 'cat');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    network.goOnline();

    await pressSignOut();
    await waitFor(() => expect(app.location()).toBe('/login'));
    expect(serverWords()).toHaveLength(2);
  });

  test('warns when the server will not take the changes', async () => {
    await openMyVocabulary();
    network.goOffline();
    await addWord('kot', 'cat');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    network.goOnline();
    remote.fail({ op: 'setDoc' });

    await pressSignOut();
    expect(await findDialog('Sign out and lose changes?')).toBeInTheDocument();
  });
});
