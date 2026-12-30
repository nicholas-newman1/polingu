import { Button, Stack, Tooltip, Typography } from '@mui/material';
import Mic from '@mui/icons-material/Mic';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Stop from '@mui/icons-material/Stop';
import { BoxIconButton } from '../../../components/BoxIconButton';
import { RevealButton } from '../../../components/flashcardStyles';
import { useAppSettings } from '../../../contexts/AppSettingsContext';
import { useRecorder } from '../../../hooks/useRecorder';
import { formatDuration } from '../../../lib/utils/formatDuration';

/** Turns on saying the answer aloud before it is revealed. */
export function SpeakFirstToggle() {
  const { settings, updateSettings } = useAppSettings();
  const isOn = settings.speakFirst;
  const label = isOn ? 'Stop saying answers aloud first' : 'Say answers aloud first';

  return (
    <Tooltip title={label}>
      <BoxIconButton
        onClick={() => updateSettings({ speakFirst: !isOn })}
        size="small"
        active={isOn}
        aria-label={label}
        aria-pressed={isOn}
      >
        <Mic fontSize="small" />
      </BoxIconButton>
    </Tooltip>
  );
}

interface SpeakFirstActionsProps {
  /** Called before the microphone is turned on. */
  onStart: () => void;
  onSpoken: (recording: Blob) => void;
  /** Reveals the answer without a recording. */
  onReveal: () => void;
}

/** Records the learner's answer, in place of the button that reveals it. */
export function SpeakFirstActions({ onStart, onSpoken, onReveal }: SpeakFirstActionsProps) {
  const { status, seconds, error, start, stop } = useRecorder(onSpoken);

  const speak = () => {
    onStart();
    start();
  };

  return (
    <>
      {error && (
        <Typography variant="body2" color="error" role="alert">
          {error}
        </Typography>
      )}
      <RevealButton
        fullWidth
        size="large"
        variant="contained"
        startIcon={status === 'idle' && <Mic />}
        onClick={status === 'idle' ? speak : stop}
      >
        {status === 'idle' && 'Say it in Polish'}
        {status === 'starting' && 'Starting the microphone…'}
        {status === 'recording' && `Done · ${formatDuration(seconds)}`}
      </RevealButton>
      <Button fullWidth color="inherit" onClick={onReveal} sx={{ color: 'text.secondary' }}>
        Reveal without speaking
      </Button>
    </>
  );
}

interface Playback {
  isPlaying: boolean;
  onToggle: () => void;
}

/** Plays the learner's answer and the card's audio, to hear the difference. */
export function CompareButtons({ spoken, card }: { spoken: Playback; card?: Playback }) {
  const button = (label: string, { isPlaying, onToggle }: Playback) => (
    <Button
      size="small"
      variant="outlined"
      startIcon={isPlaying ? <Stop /> : <PlayArrow />}
      onClick={onToggle}
      aria-pressed={isPlaying}
    >
      {label}
    </Button>
  );

  return (
    <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
      {button('You', spoken)}
      {card && button('Polish', card)}
    </Stack>
  );
}
