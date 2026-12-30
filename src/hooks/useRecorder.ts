import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_SPEECH_SECONDS } from '../lib/audio/speech';
import { pauseOtherAudio } from '../lib/audio/audioModeBus';

const DISCONNECTED = 'The microphone was disconnected. Please say it again.';

/** Why the microphone didn't start, and what the learner can do about it. */
function describeMicrophoneError(error: unknown): string {
  switch ((error as { name?: string } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return "The microphone is blocked. Allow it for this site in your browser's settings, then try again.";
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found. Connect one, then try again.';
    case 'NotReadableError':
    case 'AbortError':
      return "The microphone couldn't be started. Close other apps that use it, then try again.";
    default:
      console.error('Failed to start recording:', error);
      return "The microphone couldn't be started. Please try again.";
  }
}

/**
 * What Chrome records anyway. Safari's own choice is MP4, which some versions cut short or
 * can't decode again.
 */
const PREFERRED_TYPE = 'audio/webm;codecs=opus';

const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia !== undefined;

interface Session {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  /** Counts the seconds; set once the recording has really started. */
  timer?: number;
  /** The learner is done, so the recording is wanted when it is ready. */
  finished: boolean;
}

export interface Recorder {
  /** `starting` until the microphone is really on, which can include a permission prompt. */
  status: 'idle' | 'starting' | 'recording';
  /** Whole seconds recorded so far. */
  seconds: number;
  /** Why the last recording didn't work out, for the learner. */
  error: string | null;
  start: () => void;
  /** Ends the recording and hands it over; one that hasn't really started is dropped. */
  stop: () => void;
  /** Drops the recording. */
  cancel: () => void;
}

/**
 * Records the learner's voice and gives each recording to `onRecorded`. The microphone is on
 * only between `start` and `stop` or `cancel`, and a recording stops by itself at
 * MAX_SPEECH_SECONDS.
 */
export function useRecorder(onRecorded: (recording: Blob) => void): Recorder {
  const [status, setStatus] = useState<Recorder['status']>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Null when nothing is being recorded, so anything that arrives late is recognised as such.
  const sessionRef = useRef<Session | null>(null);
  const onRecordedRef = useRef(onRecorded);

  useEffect(() => {
    onRecordedRef.current = onRecorded;
  }, [onRecorded]);

  const end = useCallback((message: string | null) => {
    const session = sessionRef.current;
    sessionRef.current = null;
    window.clearInterval(session?.timer);
    session?.stream?.getTracks().forEach((track) => track.stop());
    setStatus('idle');
    setSeconds(0);
    setError(message);
  }, []);

  const cancel = useCallback(() => end(null), [end]);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.finished) return;
    if (session.timer === undefined) {
      cancel();
      return;
    }
    session.finished = true;
    session.recorder?.stop();
  }, [cancel]);

  const record = useCallback(
    (session: Session, stream: MediaStream) => {
      const isCurrent = () => sessionRef.current === session;
      const recorder = new MediaRecorder(
        stream,
        MediaRecorder.isTypeSupported(PREFERRED_TYPE) ? { mimeType: PREFERRED_TYPE } : undefined
      );
      session.recorder = recorder;
      const pieces: Blob[] = [];

      recorder.ondataavailable = ({ data }) => pieces.push(data);
      recorder.onstart = () => {
        if (!isCurrent()) return;
        const startedAt = Date.now();
        setStatus('recording');
        session.timer = window.setInterval(() => {
          const elapsed = (Date.now() - startedAt) / 1000;
          setSeconds(Math.floor(elapsed));
          if (elapsed >= MAX_SPEECH_SECONDS) stop();
        }, 200);
      };
      // Also reached without `stop`, when the microphone goes away.
      recorder.onstop = () => {
        if (!isCurrent()) return;
        end(session.finished ? null : DISCONNECTED);
        if (session.finished) onRecordedRef.current(new Blob(pieces, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        if (isCurrent()) end(DISCONNECTED);
      };
      recorder.start();
    },
    [end, stop]
  );

  const start = useCallback(async () => {
    if (sessionRef.current) return;
    if (!canRecord()) {
      setError("This browser can't record sound here.");
      return;
    }
    const session: Session = { finished: false };
    sessionRef.current = session;
    setError(null);
    setStatus('starting');
    pauseOtherAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (sessionRef.current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      record(session, stream);
    } catch (error) {
      if (sessionRef.current === session) end(describeMicrophoneError(error));
    }
  }, [end, record]);

  // Leaving the page turns the microphone off.
  useEffect(() => cancel, [cancel]);

  return useMemo(
    () => ({ status, seconds, error, start: () => void start(), stop, cancel }),
    [status, seconds, error, start, stop, cancel]
  );
}
