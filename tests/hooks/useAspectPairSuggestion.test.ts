import { beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { suggestAspectPair } from '../../src/lib/suggestAspectPair';
import { useAspectPairSuggestion } from '../../src/hooks/useAspectPairSuggestion';

// suggestAspectPair calls a Cloud Function.
vi.mock('../../src/lib/suggestAspectPair', () => ({ suggestAspectPair: vi.fn() }));

const robić = { imperfective: 'robić', perfective: 'zrobić', combined: 'robić / zrobić' };
const forms = { robić: 'robię, robisz', zrobić: 'zrobię, zrobisz' };

/** The Add dialog's Polish field, driven by the hook and by typing. */
function renderSuggestion(enabled = true) {
  let polish = '';
  const onVerb = vi.fn();
  const hook = renderHook(
    ({ enabled }) =>
      useAspectPairSuggestion({
        enabled,
        polish,
        english: 'to do',
        setPolish: (value) => {
          polish = value;
        },
        onVerb,
      }),
    { initialProps: { enabled } }
  );
  const rerender = (props = { enabled }) => hook.rerender(props);
  return {
    hook,
    onVerb,
    polish: () => polish,
    type: async (value: string) => {
      polish = value;
      rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });
      rerender();
    },
    rerender,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});

describe('useAspectPairSuggestion', () => {
  test('fills in the other aspect, marks the word a verb and counts as checked', async () => {
    vi.mocked(suggestAspectPair).mockResolvedValue({ isVerb: true, pair: robić, forms });
    const s = renderSuggestion();

    await s.type('robić');

    expect(suggestAspectPair).toHaveBeenCalledWith('robić', 'to do');
    expect(s.polish()).toBe('robić / zrobić');
    expect(s.onVerb).toHaveBeenCalled();
    s.rerender();
    expect(s.hook.result.current).toMatchObject({
      filled: true,
      checked: true,
      hint: 'robię, robisz / zrobię, zrobisz',
    });
  });

  test('undo puts the typed word back, keeps only its forms and still counts as checked', async () => {
    vi.mocked(suggestAspectPair).mockResolvedValue({ isVerb: true, pair: robić, forms });
    const s = renderSuggestion();
    await s.type('robić');
    s.rerender();

    act(() => s.hook.result.current.undo());
    s.rerender();

    expect(s.polish()).toBe('robić');
    expect(s.hook.result.current).toMatchObject({
      filled: false,
      checked: true,
      hint: 'robię, robisz',
    });
    await s.type('robić');
    expect(suggestAspectPair).toHaveBeenCalledTimes(1);
  });

  test('reports a verb with no pair, leaves the field alone and gives its forms', async () => {
    vi.mocked(suggestAspectPair).mockResolvedValue({
      isVerb: true,
      pair: null,
      forms: { musieć: 'muszę, musisz' },
    });
    const s = renderSuggestion();

    await s.type('musieć');

    expect(s.polish()).toBe('musieć');
    expect(s.hook.result.current).toMatchObject({
      noPair: true,
      checked: true,
      hint: 'muszę, musisz',
    });
  });

  test('gives no hint once the field holds something the lookup did not cover', async () => {
    vi.mocked(suggestAspectPair).mockResolvedValue({ isVerb: true, pair: robić, forms });
    const s = renderSuggestion();
    await s.type('robić');

    await s.type('robić / zrobić coś');

    expect(s.hook.result.current.hint).toBeNull();
  });

  test('does not look up phrases, nouns that cannot be verbs or when disabled', async () => {
    const s = renderSuggestion();
    await s.type('idziemy do domu');
    await s.type('dom');

    const learner = renderSuggestion(false);
    await learner.type('robić');

    expect(suggestAspectPair).not.toHaveBeenCalled();
    expect(learner.hook.result.current.checked).toBe(false);
  });

  test('leaves the word unchecked when the lookup fails, for the server to handle', async () => {
    vi.mocked(suggestAspectPair).mockRejectedValue(new Error('offline'));
    const s = renderSuggestion();

    await s.type('robić');

    expect(s.polish()).toBe('robić');
    expect(s.hook.result.current).toMatchObject({ loading: false, checked: false });
  });
});
