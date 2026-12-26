import { describe, expect, test, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  callables,
  quiesce,
  renderApp,
  setupUiTests,
  waitForReviewData,
  ADMIN,
} from './support/app';
import { seedCustom, serverItems, word } from './support/data';
import { remote } from './support/firestore';
import { choose, columnValues, findSnackbar, press, settle, type } from './support/ui';

vi.mock('firebase/firestore', () => import('./support/firestore'));
vi.mock('firebase/functions', () => import('./support/functions'));
vi.mock('firebase/storage', () => import('./support/storage'));
vi.mock('firebase/auth', () => import('./support/auth'));

setupUiTests();

const example = (polish: string, english: string, meaning?: string) => ({
  polish,
  english,
  ...(meaning && { meaning }),
});

/** Three drafts for any word, e.g. "kot 1." = "cat 1.". */
function draftService() {
  callables.set<{ polish: string; english: string }>('generateExample', ({ polish, english }) => ({
    examples: [1, 2, 3].map((n) => example(`${polish} ${n}.`, `${english} ${n}.`)),
  }));
}

const pies = { id: 2, polish: 'pies', english: 'dog' };

async function openPage() {
  remote.seed('vocabulary/1', { id: 1, polish: 'kot', english: 'cat', partOfSpeech: 'noun' });
  remote.seed('vocabulary/2', pies);
  remote.seed('vocabulary/3', {
    id: 3,
    polish: 'dom',
    english: 'house',
    examples: [{ id: 'e1', polish: 'Mam dom.', english: 'I have a house.' }],
  });
  // Without a built-in sentence the app takes its offline copy for empty and never uses it.
  remote.seed('sentences/s1', { id: 's1', polish: 'Mam dom.', english: 'I have a house.' });
  seedCustom(ADMIN.uid, 'customVocabulary', [word('custom_1', 'kawa', 'coffee')]);
  const app = renderApp('/admin/missing-sentences', { account: ADMIN });
  await screen.findByRole('button', { name: /^Draft next/ });
  await waitForReviewData();
  await act(quiesce);
  return app;
}

const draft = (polish: string) =>
  fireEvent.click(screen.getByRole('button', { name: `draft sentences for ${polish}` }));
const card = (polish: string) => screen.findByRole('group', { name: polish });
const saved = (id: number) => remote.get(`vocabulary/${id}`)?.examples;

describe('Missing sentences', () => {
  test('lists the built-in and own words without a sentence, and filters them', async () => {
    await openPage();
    expect(columnValues('Polish')).toEqual(['kot', 'pies', 'kawa']);
    expect(screen.getByText(/^2 built-in and 1 of your own words/)).toBeInTheDocument();

    await choose('Source', 'My words');
    expect(columnValues('Polish')).toEqual(['kawa']);
    await choose('Source', 'All');
    await choose('Part of Speech', 'Noun');
    expect(columnValues('Polish')).toEqual(['kot']);
    await choose('Part of Speech', 'Not set');
    type(screen.getByPlaceholderText('Search words...'), 'DOG');
    expect(columnValues('Polish')).toEqual(['pies']);
  });

  test('drafts two sentences for each of the next words, and saves the ticked ones', async () => {
    draftService();
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Draft next 3' }));

    const kot = await card('kot');
    expect(await within(kot).findByText('kot 1.')).toBeInTheDocument();
    expect(within(kot).getByText('kot 2.')).toBeInTheDocument();
    expect(within(kot).queryByText('kot 3.')).toBeNull();
    expect(callables.callsTo('generateExample')).toEqual([
      { polish: 'kot', english: 'cat', partOfSpeech: 'noun' },
      { polish: 'pies', english: 'dog' },
      { polish: 'kawa', english: 'coffee' },
    ]);

    fireEvent.click(within(kot).getByText('kot 1.'));
    await press(within(kot).getByRole('button', { name: 'Save (1)' }));
    expect(await findSnackbar('Sentences saved for "kot"')).toBeInTheDocument();
    expect(saved(1)).toEqual([{ id: expect.any(String), polish: 'kot 2.', english: 'cat 2.' }]);
    expect(screen.queryByRole('group', { name: 'kot' })).toBeNull();
    expect(screen.getByRole('group', { name: 'pies' })).toBeInTheDocument();
    expect(screen.getByText(/^1 built-in and 1 of your own words/)).toBeInTheDocument();
  });

  test('a verb card keeps sentences for both of its aspects', async () => {
    remote.seed('vocabulary/4', { id: 4, polish: 'robić / zrobić', english: 'to do' });
    callables.set('generateExample', () => ({
      examples: [
        example('Robię obiad.', 'I am making dinner.', 'robić'),
        example('Co robisz?', 'What are you doing?', 'robić'),
        example('Zrobiłem obiad.', 'I made dinner.', 'zrobić'),
        example('Zrobię to jutro.', 'I will do it tomorrow.', 'zrobić'),
      ],
    }));
    await openPage();
    draft('robić / zrobić');

    const pair = await card('robić / zrobić');
    // The card opens above the table, out of sight of the row it was picked from.
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([pair]);
    expect(await within(pair).findAllByText('(zrobić)')).toHaveLength(2);
    await press(within(pair).getByRole('button', { name: 'Save (4)' }));
    await waitFor(() => expect(saved(4)).toHaveLength(4));
  });

  test('an own word’s sentences are saved with the learner’s words', async () => {
    draftService();
    await openPage();
    draft('kawa');
    await press(await within(await card('kawa')).findByRole('button', { name: 'Save (2)' }));

    await findSnackbar('Sentences saved for "kawa"');
    expect(serverItems(ADMIN.uid, 'customVocabulary').custom_1).toMatchObject({
      polish: 'kawa',
      examples: [{ polish: 'kawa 1.' }, { polish: 'kawa 2.' }],
    });
    expect(columnValues('Polish')).toEqual(['kot', 'pies']);
  });

  test('a draft can be edited and joined by a sentence of one’s own', async () => {
    draftService();
    await openPage();
    draft('kot');
    const kot = await card('kot');
    fireEvent.click(await within(kot).findByRole('button', { name: 'edit kot 1.' }));
    type(within(kot).getByDisplayValue('kot 1.'), ' Kot śpi. ');
    type(within(kot).getByDisplayValue('cat 1.'), 'The cat sleeps.');

    fireEvent.click(within(kot).getByRole('button', { name: 'Write my own' }));
    const polishFields = within(kot).getAllByRole('textbox', { name: 'Polish' });
    type(polishFields[1], 'Kot je.');
    // A half-written sentence would be lost with the card.
    expect(within(kot).getByRole('button', { name: /^Save/ })).toBeDisabled();
    type(within(kot).getAllByRole('textbox', { name: 'English' })[1], 'The cat eats.');

    await press(within(kot).getByRole('button', { name: 'Save (3)' }));
    await waitFor(() =>
      expect(saved(1)).toEqual([
        { id: expect.any(String), polish: 'kot 2.', english: 'cat 2.' },
        { id: expect.any(String), polish: 'Kot śpi.', english: 'The cat sleeps.' },
        { id: expect.any(String), polish: 'Kot je.', english: 'The cat eats.' },
      ])
    );
  });

  test('sentences added elsewhere since the page loaded are kept', async () => {
    draftService();
    await openPage();
    draft('pies');
    const save = await within(await card('pies')).findByRole('button', { name: 'Save (2)' });
    const elsewhere = { id: 'e9', polish: 'Mam psa.', english: 'I have a dog.' };
    remote.seed('vocabulary/2', { ...pies, examples: [elsewhere] });

    await press(save);
    await findSnackbar('Sentences saved for "pies"');
    expect(saved(2)).toMatchObject([elsewhere, { polish: 'pies 1.' }, { polish: 'pies 2.' }]);
  });

  test('an own word is written once, so nothing added meanwhile is overwritten', async () => {
    draftService();
    await openPage();
    draft('kawa');
    await press(await within(await card('kawa')).findByRole('button', { name: 'Save (2)' }));
    await findSnackbar('Sentences saved for "kawa"');
    await act(quiesce);
    expect(remote.callsTo('updateDoc', 'setDoc').filter((c) => c.includes('kawa'))).toEqual([]);
    expect(remote.callsTo('updateDoc', 'setDoc').filter((c) => c.includes('custom_1'))).toEqual([]);
  });

  test('Save waits for the English to follow a change to the Polish', async () => {
    draftService();
    callables.set<{ text: string }>('translate', ({ text }) => ({
      translatedText: `EN(${text})`,
      charsUsedToday: 1,
      resetTime: '',
    }));
    await openPage();
    draft('kot');
    const kot = await card('kot');
    await within(kot).findByText('kot 1.');
    fireEvent.click(within(kot).getByRole('button', { name: 'Write my own' }));
    const polish = within(kot).getByRole('textbox', { name: 'Polish' });
    const english = within(kot).getByRole('textbox', { name: 'English' });
    type(polish, 'Kot je.');
    await waitFor(() => expect(english).toHaveValue('EN(Kot je.)'));

    type(polish, 'Kot je rybę.');
    expect(within(kot).getByRole('button', { name: 'Save (3)' })).toBeDisabled();
    await press(within(kot).getByRole('button', { name: 'Save (3)' }));
    await waitFor(() => expect(saved(1)).toHaveLength(3));
    expect((saved(1) as unknown[])[2]).toMatchObject({ english: 'EN(Kot je rybę.)' });
  });

  test('a refused save keeps the card and its drafts', async () => {
    draftService();
    await openPage();
    draft('kot');
    const kot = await card('kot');
    const save = await within(kot).findByRole('button', { name: 'Save (2)' });
    remote.fail({ op: 'runTransaction' }, { times: 1 });
    await press(save);
    expect(await findSnackbar('Failed to save. Please try again.')).toBeInTheDocument();
    expect(within(kot).getByText('kot 1.')).toBeInTheDocument();

    await press(save);
    await waitFor(() => expect(saved(1)).toHaveLength(2));
  });

  test('a failed draft can be tried again', async () => {
    callables.set('generateExample', () => {
      throw new Error('overloaded');
    });
    await openPage();
    draft('kot');
    const kot = await card('kot');
    expect(
      await within(kot).findByText('Failed to draft sentences. Please try again.')
    ).toBeInTheDocument();
    draftService();
    fireEvent.click(within(kot).getByRole('button', { name: 'Try again' }));
    expect(await within(kot).findByText('kot 1.')).toBeInTheDocument();
  });

  test('a word skipped for now goes back to the list but is not drafted with the next ones', async () => {
    draftService();
    await openPage();
    draft('kot');
    fireEvent.click(within(await card('kot')).getByRole('button', { name: 'Skip for now' }));

    expect(screen.queryByRole('group', { name: 'kot' })).toBeNull();
    expect(columnValues('Polish')).toEqual(['kot', 'pies', 'kawa']);
    fireEvent.click(screen.getByRole('button', { name: 'Draft next 2' }));
    expect(await card('pies')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'kot' })).toBeNull();
  });

  test('a sync that began before a save does not bring the word back', async () => {
    draftService();
    await openPage();
    draft('kot');
    const save = await within(await card('kot')).findByRole('button', { name: 'Save (2)' });
    // The sync reads the four built-in collections; hold them until after the save.
    const holds = Array.from({ length: 4 }, () => remote.hold('getDocs'));
    act(() => void window.dispatchEvent(new Event('focus')));
    await settle(100);
    await press(save);
    await findSnackbar('Sentences saved for "kot"');
    await act(async () => {
      holds.forEach((hold) => hold.release());
      await quiesce();
    });
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
  });

  test('the last words stay open until dealt with, even once they have sentences', async () => {
    draftService();
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Draft next 3' }));
    await within(await card('kot')).findByText('kot 1.');
    expect(screen.getByText('No more words to draft')).toBeInTheDocument();
    expect(screen.queryByText('No words match your filters')).toBeNull();

    const elsewhere = [{ id: 'e9', polish: 'x', english: 'y' }];
    for (const id of [1, 2]) {
      remote.seed(`vocabulary/${id}`, { ...remote.get(`vocabulary/${id}`), examples: elsewhere });
    }
    seedCustom(ADMIN.uid, 'customVocabulary', [
      word('custom_1', 'kawa', 'coffee', { examples: elsewhere }),
    ]);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await quiesce();
    });
    expect(await screen.findByText(/^0 built-in and 0 of your own words/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'kot' })).toBeInTheDocument();
    for (const polish of ['kot', 'pies', 'kawa']) {
      fireEvent.click(within(await card(polish)).getByRole('button', { name: 'Skip for now' }));
    }
    expect(screen.getByText('Every vocabulary card has an example sentence.')).toBeInTheDocument();
  });

  test('a background sync neither redrafts a word nor loses its drafts', async () => {
    draftService();
    await openPage();
    draft('kot');
    const kot = await card('kot');
    fireEvent.click(await within(kot).findByRole('button', { name: 'edit kot 1.' }));
    type(within(kot).getByDisplayValue('kot 1.'), 'Kot śpi.');

    remote.seed('vocabulary/5', { id: 5, polish: 'mysz', english: 'mouse' });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await quiesce();
    });
    await waitFor(() => expect(columnValues('Polish')).toContain('mysz'));
    expect(within(kot).getByDisplayValue('Kot śpi.')).toBeInTheDocument();
    expect(callables.callsTo('generateExample')).toHaveLength(1);
  });
});

describe('Words skipped permanently', () => {
  const skip = (polish: string) =>
    fireEvent.click(screen.getByRole('button', { name: `skip ${polish} permanently` }));
  const skippedSection = (count: number) =>
    screen.findByRole('button', { name: `Permanently skipped (${count})` });
  const skippedTable = () => screen.findByRole('table', { name: 'Permanently skipped words' });

  test('are not offered again, on a later visit or while a reload is still syncing', async () => {
    const app = await openPage();
    skip('kot');
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
    expect(screen.getByText(/^1 built-in and 1 of your own words/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draft next 2' })).toBeInTheDocument();
    await findSnackbar('Skipped "kot" permanently');
    expect(remote.get('vocabulary/1')).toEqual({
      id: 1,
      polish: 'kot',
      english: 'cat',
      partOfSpeech: 'noun',
      examplesSkipped: true,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Missing Sentences/ }));
    expect(await screen.findByRole('button', { name: 'Draft next 2' })).toBeInTheDocument();
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
    app.unmount();

    const holds = Array.from({ length: 4 }, () => remote.hold('getDocs'));
    renderApp('/admin/missing-sentences', { account: ADMIN });
    expect(await screen.findByRole('button', { name: 'Draft next 2' })).toBeInTheDocument();
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
    expect(await skippedSection(1)).toBeInTheDocument();
    await act(async () => {
      holds.forEach((hold) => hold.release());
      await quiesce();
    });
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
  });

  test('can be skipped from their card, and brought back with Undo', async () => {
    draftService();
    await openPage();
    draft('kawa');
    const kawa = await card('kawa');
    await within(kawa).findByText('kawa 1.');
    fireEvent.click(within(kawa).getByRole('button', { name: 'Skip permanently' }));
    expect(screen.queryByRole('group', { name: 'kawa' })).toBeNull();
    expect(columnValues('Polish')).toEqual(['kot', 'pies']);

    const snackbar = await findSnackbar('Skipped "kawa" permanently');
    const own = () => serverItems(ADMIN.uid, 'customVocabulary').custom_1;
    expect(own()).toEqual({ ...word('custom_1', 'kawa', 'coffee'), examplesSkipped: true });
    fireEvent.click(within(snackbar).getByRole('button', { name: 'Undo' }));
    expect(columnValues('Polish')).toEqual(['kot', 'pies', 'kawa']);
    await findSnackbar('"kawa" is back on the list');
    expect(own()).toMatchObject({ examplesSkipped: false });
  });

  test('are listed apart, follow the filters and can be restored', async () => {
    draftService();
    remote.seed('vocabulary/4', { id: 4, polish: 'a', english: 'and', examplesSkipped: true });
    remote.seed('vocabulary/5', { id: 5, polish: 'i', english: 'and', examplesSkipped: true });
    await openPage();
    expect(columnValues('Polish')).toEqual(['kot', 'pies', 'kawa']);
    expect(screen.queryByRole('table', { name: 'Permanently skipped words' })).toBeNull();

    fireEvent.click(await skippedSection(2));
    const table = await skippedTable();
    expect(within(table).getByText('a')).toBeInTheDocument();
    type(screen.getByPlaceholderText('Search words...'), 'i');
    expect(within(table).queryByText('a')).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: 'restore i' }));
    await findSnackbar('"i" is back on the list');
    expect(remote.get('vocabulary/5')).toMatchObject({ examplesSkipped: false });
    expect(await skippedSection(1)).toBeInTheDocument();

    type(screen.getByPlaceholderText('Search words...'), '');
    fireEvent.click(screen.getByRole('button', { name: 'Draft next 4' }));
    expect(await card('i')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'a' })).toBeNull();
  });

  test('a word whose skip is refused goes back on the list', async () => {
    await openPage();
    remote.fail({ op: 'updateDoc' }, { times: 1 });
    skip('kot');
    expect(await findSnackbar('Failed to save. Please try again.')).toBeInTheDocument();
    expect(columnValues('Polish')).toEqual(['kot', 'pies', 'kawa']);
    expect(screen.queryByRole('button', { name: /^Permanently skipped/ })).toBeNull();
  });

  test('a sync that began before the skip does not bring the word back', async () => {
    await openPage();
    const holds = Array.from({ length: 4 }, () => remote.hold('getDocs'));
    act(() => void window.dispatchEvent(new Event('focus')));
    await settle(100);
    skip('kot');
    await findSnackbar('Skipped "kot" permanently');
    await act(async () => {
      holds.forEach((hold) => hold.release());
      await quiesce();
    });
    expect(columnValues('Polish')).toEqual(['pies', 'kawa']);
  });

  test('count as dealt with once no other word is missing sentences', async () => {
    await openPage();
    for (const polish of ['kot', 'pies', 'kawa']) skip(polish);
    expect(
      await screen.findByText('Every vocabulary card has an example sentence or is skipped.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Draft next/ })).toBeNull();

    fireEvent.click(await skippedSection(3));
    fireEvent.click(within(await skippedTable()).getByRole('button', { name: 'restore pies' }));
    expect(await screen.findByRole('button', { name: 'Draft next 1' })).toBeInTheDocument();
  });
});
