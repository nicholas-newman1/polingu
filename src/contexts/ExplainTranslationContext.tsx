import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ExplanationSheet, type ExplanationState } from '../components/ExplanationSheet';
import { useAuthContext } from './AuthContext';
import { explainTranslation, ExplainLimitError, type Explanation } from '../lib/explainTranslation';
import { explanationKey } from '../lib/explainText';
import { getSavedExplanation } from '../lib/savedExplanations';
import { TranslationNoticeError } from '../lib/translate';

export interface ExplainTarget {
  /** The Polish word or phrase, as tapped or selected. */
  text: string;
  /** The sentence it was in. */
  context?: string;
  /** The tooltip's translation, shown at the top of the sheet. */
  translation?: string | null;
}

interface ExplainTranslationContextValue {
  openExplanation: (target: ExplainTarget) => void;
  /** Whether `target` was explained before on this device, so it opens offline. */
  isSaved: (target: Pick<ExplainTarget, 'text' | 'context'>) => boolean;
}

const ExplainTranslationContext = createContext<ExplainTranslationContextValue | null>(null);

function describeError(error: unknown): ExplanationState {
  if (error instanceof ExplainLimitError) {
    const time = new Date(error.resetTime).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    return {
      status: 'error',
      message: `You've used today's explanations. More are available after ${time}.`,
      canRetry: false,
    };
  }
  if (error instanceof TranslationNoticeError) {
    return { status: 'error', message: error.message, canRetry: false };
  }
  return {
    status: 'error',
    message: navigator.onLine
      ? "Couldn't load the explanation."
      : "You're offline. Connect to see more about this.",
    canRetry: true,
  };
}

/**
 * "More about this word" for the tap and selection tooltips: opens a sheet and asks the
 * server for the explanation only then. Only signed-in learners get it, as the server
 * explains only for them.
 */
export function ExplainTranslationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuthContext();
  const [target, setTarget] = useState<ExplainTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ExplanationState>({ status: 'loading' });
  const currentKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef(new Map<string, Promise<Explanation>>());

  const load = useCallback((next: ExplainTarget) => {
    const key = explanationKey(next.text, next.context);
    currentKeyRef.current = key;

    const saved = getSavedExplanation(key);
    if (saved) {
      setState({ status: 'done', explanation: saved });
      return;
    }

    setState({ status: 'loading' });
    let pending = inFlightRef.current.get(key);
    if (!pending) {
      pending = explainTranslation(next.text, next.context);
      inFlightRef.current.set(key, pending);
      const forget = () => inFlightRef.current.delete(key);
      pending.then(forget, forget);
    }
    pending.then(
      (explanation) => {
        if (currentKeyRef.current === key) setState({ status: 'done', explanation });
      },
      (error: unknown) => {
        if (currentKeyRef.current === key) setState(describeError(error));
      }
    );
  }, []);

  const openExplanation = useCallback(
    (next: ExplainTarget) => {
      setTarget(next);
      setOpen(true);
      load(next);
    },
    [load]
  );

  const isSaved = useCallback(
    ({ text, context }: Pick<ExplainTarget, 'text' | 'context'>) =>
      !!getSavedExplanation(explanationKey(text, context)),
    []
  );

  const close = useCallback(() => {
    setOpen(false);
    currentKeyRef.current = null;
  }, []);

  const retry = useCallback(() => {
    if (target) load(target);
  }, [target, load]);

  const value = useMemo(
    () => (user ? { openExplanation, isSaved } : null),
    [user, openExplanation, isSaved]
  );

  return (
    <ExplainTranslationContext.Provider value={value}>
      {children}
      {target && (
        <ExplanationSheet
          open={open}
          target={target}
          state={state}
          onClose={close}
          onRetry={retry}
        />
      )}
    </ExplainTranslationContext.Provider>
  );
}

/** Null outside the app layout and for guests, where there is no explain button. */
export function useExplainTranslation() {
  return useContext(ExplainTranslationContext);
}
