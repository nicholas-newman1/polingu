import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuthContext } from './AuthContext';
import { useAppSettings } from './AppSettingsContext';
import { useSpeechPlayer, type SpeechPlayer } from '../hooks/useSpeechPlayer';
import {
  requestPhrase,
  requestRecap,
  requestReply,
  toConversationError,
  transcribe,
} from '../lib/conversation';
import {
  conversationReducer,
  hasSpoken,
  NO_CONVERSATION,
  type ConversationState,
  type ConversationStep,
  type ConversationTopic,
} from '../lib/conversationState';
import { createSpeechUrl } from '../lib/audio/speech';
import type { ConversationLine } from '../types/conversation';

interface ConversationContextType {
  conversation: ConversationState;
  player: SpeechPlayer;
  start: (topic: ConversationTopic) => void;
  /** Takes the learner's turn: writes down what they said, then gets an answer to it. */
  sendSpeech: (recording: Blob) => void;
  /** Repeats the step that failed. */
  retry: () => void;
  /** Takes back the learner's last turn, and the answer to it, so they can say it again. */
  takeBack: () => void;
  /**
   * Finds out how to say something and keeps it in the conversation as `phrase`. Resolves to
   * false when the answer is no longer wanted; rejects with a ConversationError.
   */
  askPhrase: (english: string) => Promise<boolean>;
  cancelPhrase: () => void;
  dismissPhrase: () => void;
  /** Looks back at the conversation, or leaves it when the learner hasn't said anything. */
  finish: () => void;
  /** Returns to the conversation when looking back at it didn't work. */
  goOn: () => void;
  reset: () => void;
  /** Lines play by themselves only between a call to this and to the function it returns. */
  openPage: () => () => void;
}

const ConversationContext = createContext<ConversationContextType | null>(null);

export function useConversation(): ConversationContextType {
  const context = useContext(ConversationContext);
  if (!context) throw new Error('useConversation must be used within ConversationProvider');
  return context;
}

/**
 * The conversation the learner is having, kept while they visit other pages but nowhere else:
 * a reload starts afresh. Every request starts from something the learner did, never from an
 * effect, as each one costs money.
 */
export function ConversationProvider({ children }: { children: ReactNode }) {
  const uid = useAuthContext().user?.uid ?? null;
  const { settings } = useAppSettings();
  const [conversation, dispatch] = useReducer(conversationReducer, NO_CONVERSATION);
  const player = useSpeechPlayer(settings.conversationSpeed);
  const { play, stop, unlock } = player;

  // Each goes up when an answer that is still on its way stops being wanted.
  const stepRef = useRef(0);
  const phraseRef = useRef(0);
  const audioUrlsRef = useRef<string[]>([]);
  const recordingRef = useRef<Blob | null>(null);
  const pageOpenRef = useRef(false);

  const dropAnswers = useCallback(() => {
    stepRef.current++;
    phraseRef.current++;
  }, []);

  const clear = useCallback(() => {
    dropAnswers();
    stop();
    recordingRef.current = null;
    audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    audioUrlsRef.current = [];
  }, [dropAnswers, stop]);

  // One learner's conversation is never shown to the next.
  const [owner, setOwner] = useState(uid);
  if (owner !== uid) {
    setOwner(uid);
    dispatch({ type: 'reset' });
  }
  useEffect(() => clear, [uid, clear]);

  const keepAudio = (audio: string | null) => {
    if (audio === null) return null;
    const url = createSpeechUrl(audio);
    audioUrlsRef.current.push(url);
    return url;
  };

  const playIfOpen = (url: string | null) => {
    if (url && pageOpenRef.current) play(url);
  };

  const perform = async <T,>(
    step: ConversationStep,
    work: () => Promise<T>,
    onDone: (result: T) => void
  ) => {
    dropAnswers();
    const run = stepRef.current;
    dispatch({ type: 'waiting', step });
    try {
      const result = await work();
      if (stepRef.current === run) onDone(result);
    } catch (error) {
      if (stepRef.current !== run) return;
      const { message, canRetry } = toConversationError(error);
      dispatch({ type: 'failed', step, message, canRetry });
    }
  };

  const askForReply = ({ setup }: ConversationTopic, lines: ConversationLine[]) =>
    perform(
      'reply',
      () => requestReply(setup, lines),
      ({ polish, english, audio, ended }) => {
        const line = { polish, english, audioUrl: keepAudio(audio) };
        dispatch({ type: 'replied', line, ended });
        playIfOpen(line.audioUrl);
      }
    );

  const start = (topic: ConversationTopic) => {
    clear();
    unlock();
    dispatch({ type: 'started', topic });
    void askForReply(topic, []);
  };

  const sendSpeech = (recording: Blob) => {
    const { topic, lines } = conversation;
    if (!topic) return;
    recordingRef.current = recording;
    void perform(
      'transcribe',
      () => transcribe(recording),
      (text) => {
        recordingRef.current = null;
        dispatch({ type: 'heard', text });
        if (text) void askForReply(topic, [...lines, { role: 'learner', text }]);
      }
    );
  };

  const reset = () => {
    clear();
    dispatch({ type: 'reset' });
  };

  const finish = () => {
    const { topic, lines } = conversation;
    if (!topic || !hasSpoken(lines)) {
      reset();
      return;
    }
    stop();
    void perform(
      'recap',
      () => requestRecap(topic.setup, lines),
      ({ wentWell, corrections }) => {
        const recap = {
          wentWell,
          corrections: corrections.map(({ audio, ...correction }) => ({
            ...correction,
            audioUrl: keepAudio(audio),
          })),
        };
        dispatch({ type: 'recapped', recap });
      }
    );
  };

  const goOn = () => {
    const { topic, lines } = conversation;
    dispatch({ type: 'went-on' });
    // Finishing had dropped the answer to the last turn.
    if (topic && lines.at(-1)?.role === 'learner') void askForReply(topic, lines);
  };

  const retry = () => {
    const { topic, lines, failure } = conversation;
    if (!topic || !failure) return;
    if (failure.step === 'reply') void askForReply(topic, lines);
    else if (failure.step === 'recap') finish();
    else if (recordingRef.current) sendSpeech(recordingRef.current);
  };

  const takeBack = () => {
    dropAnswers();
    stop();
    dispatch({ type: 'took-back' });
  };

  const askPhrase = async (wanted: string) => {
    const { topic, lines } = conversation;
    if (!topic) return false;
    const request = ++phraseRef.current;
    try {
      const { polish, english, audio } = await requestPhrase(topic.setup, lines, wanted);
      if (phraseRef.current !== request) return false;
      const phrase = { polish, english, audioUrl: keepAudio(audio) };
      dispatch({ type: 'phrase-found', phrase });
      playIfOpen(phrase.audioUrl);
      return true;
    } catch (error) {
      if (phraseRef.current !== request) return false;
      throw toConversationError(error);
    }
  };

  const cancelPhrase = () => {
    phraseRef.current++;
  };

  const openPage = useCallback(() => {
    pageOpenRef.current = true;
    return () => {
      pageOpenRef.current = false;
      stop();
    };
  }, [stop]);

  return (
    <ConversationContext.Provider
      value={{
        conversation,
        player,
        start,
        sendSpeech,
        retry,
        takeBack,
        askPhrase,
        cancelPhrase,
        dismissPhrase: () => dispatch({ type: 'phrase-dismissed' }),
        finish,
        goOn,
        reset,
        openPage,
      }}
    >
      {children}
    </ConversationContext.Provider>
  );
}
