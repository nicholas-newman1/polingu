import { useCallback, useEffect, useRef, useState } from 'react';
import { useDebouncedValue } from './useDebouncedValue';
import { suggestAspectPair, type SuggestAspectPairResponse } from '../lib/suggestAspectPair';
import { conjugationHint, looksLikeInfinitive } from '../lib/utils/aspectPairs';

const LOOKUP_DELAY_MS = 700;

/** What the lookup for one typed word found; 'undone' when the learner undid its fill. */
type Result = ({ status: 'found' | 'undone' } & SuggestAspectPairResponse) | { status: 'failed' };

interface Options {
  /** Look pairs up only while this holds: an admin adding a new word. */
  enabled: boolean;
  polish: string;
  english: string;
  /** Replaces the Polish field, e.g. with "robić / zrobić". */
  setPolish: (polish: string) => void;
  /** Called when the lookup finds the word is a verb. */
  onVerb: () => void;
}

const normalize = (text: string) => text.trim().toLowerCase();

/** The word whose lookup filled the field with `current`, and the lookup of `current` itself. */
function readResults(results: Record<string, Result>, current: string) {
  const filledFrom = Object.keys(results).find((asked) => {
    const result = results[asked];
    return result.status === 'found' && result.pair?.combined === current;
  });
  return { filledFrom, own: results[current] as Result | undefined };
}

function describe(results: Record<string, Result>, current: string) {
  const { filledFrom, own } = readResults(results, current);
  const filled = filledFrom !== undefined;
  const source = filled ? results[filledFrom] : own;
  const forms = source && source.status !== 'failed' ? source.forms : undefined;
  return {
    filledFrom,
    filled,
    noPair: own?.status === 'found' && own.isVerb && !own.pair,
    checked: filled || own?.status === 'found' || own?.status === 'undone',
    /** The ja / ty forms of the verbs now in the field, for the card's notes. */
    hint: forms ? conjugationHint(current, forms) : null,
  };
}

/**
 * Fills in a new verb's other aspect while it is being added: "robić" becomes
 * "robić / zrobić", which can be undone. `checked` says whether the Polish now in the
 * field has been looked at, so the saved card can tell the server not to look again, and
 * `hint` gives the ja / ty forms of the verbs in the field ("robię, robisz / zrobię, zrobisz").
 */
export function useAspectPairSuggestion({ enabled, polish, english, setPolish, onVerb }: Options) {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (!enabled) setResults({});
  }

  const current = normalize(polish);
  const debounced = useDebouncedValue(current, LOOKUP_DELAY_MS);
  const latest = useRef({ english, setPolish, onVerb, current });
  useEffect(() => {
    latest.current = { english, setPolish, onVerb, current };
  });

  const shouldLookUp = enabled && looksLikeInfinitive(debounced) && !(debounced in results);

  useEffect(() => {
    if (!shouldLookUp) return;
    let cancelled = false;
    suggestAspectPair(debounced, latest.current.english.trim())
      .then((answer) => {
        // Skip it if the learner kept typing; it is looked up again if they come back.
        if (cancelled || latest.current.current !== debounced) return;
        if (answer.isVerb) latest.current.onVerb();
        if (answer.pair) latest.current.setPolish(answer.pair.combined);
        setResults((prev) => ({
          ...prev,
          [debounced]: { status: 'found', ...answer, forms: answer.forms ?? {} },
        }));
      })
      .catch(() => {
        // The server fills the pair in after saving when the lookup can't be made here.
        if (!cancelled) setResults((prev) => ({ ...prev, [debounced]: { status: 'failed' } }));
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLookUp, debounced]);

  const { filledFrom, ...state } = describe(results, current);

  const undo = useCallback(() => {
    if (filledFrom === undefined) return;
    setPolish(filledFrom);
    setResults((prev) => {
      const filled = prev[filledFrom];
      return filled.status === 'failed'
        ? prev
        : { ...prev, [filledFrom]: { ...filled, status: 'undone' } };
    });
  }, [filledFrom, setPolish]);

  return { loading: shouldLookUp && debounced === current, undo, ...state };
}
