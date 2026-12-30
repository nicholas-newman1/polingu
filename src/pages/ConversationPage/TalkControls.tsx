import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import Mic from '@mui/icons-material/Mic';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import { styled } from '../../lib/styled';
import { alpha } from '../../lib/theme';
import { ControlsBar } from '../../components/audioStyles';
import { CONVERSATION_CONTROLS_HEIGHT } from '../../constants/layout';
import { useAppSettings } from '../../contexts/AppSettingsContext';
import { MAX_SPEECH_SECONDS } from '../../lib/audio/speech';
import { formatDuration } from '../../lib/utils/formatDuration';
import type { Recorder } from '../../hooks/useRecorder';

/** How long before a recording ends by itself the learner is told. */
const COUNTDOWN_SECONDS = 10;

const SPEEDS = [1, 0.85, 0.7];

const ControlsRow = styled(Box)({
  display: 'grid',
  gridTemplateColumns: '1fr auto 1fr',
  alignItems: 'center',
  gap: 12,
  maxWidth: 480,
  margin: '0 auto',
});

const TalkButton = styled(ButtonBase)<{ $recording: boolean; $busy: boolean }>(
  ({ theme, $recording, $busy }) => ({
    width: 64,
    height: 64,
    borderRadius: '50%',
    backgroundColor: $busy ? theme.palette.action.disabledBackground : theme.palette.primary.main,
    color: $busy ? theme.palette.text.disabled : theme.palette.primary.contrastText,
    cursor: $busy ? 'default' : 'pointer',
    transition: 'background-color 150ms ease, transform 120ms ease',
    '&:hover': $busy ? {} : { backgroundColor: theme.palette.primary.dark },
    '&:active': $busy ? {} : { transform: 'scale(0.95)' },
    '&:focus-visible': { outline: `3px solid ${alpha(theme.palette.primary.main, 0.5)}` },
    '@keyframes listening': {
      '0%': { boxShadow: `0 0 0 0 ${alpha(theme.palette.primary.main, 0.45)}` },
      '100%': { boxShadow: `0 0 0 14px ${alpha(theme.palette.primary.main, 0)}` },
    },
    animation: $recording ? 'listening 1.4s ease-out infinite' : 'none',
    '@media (prefers-reduced-motion: reduce)': {
      animation: 'none',
      boxShadow: $recording ? `0 0 0 5px ${alpha(theme.palette.primary.main, 0.3)}` : 'none',
    },
  })
);

const SideButton = styled(Button)(({ theme }) => ({
  minWidth: 0,
  padding: theme.spacing(0.75, 1),
  fontSize: '0.85rem',
  lineHeight: 1.25,
  color: theme.palette.text.secondary,
}));

interface TalkControlsProps {
  recorder: Recorder;
  /** What the learner is waiting for before they can speak, if anything. */
  waitingFor: string | null;
  onTalk: () => void;
  onAskPhrase: () => void;
}

/** The microphone: tap to talk, tap again to send. */
export function TalkControls({ recorder, waitingFor, onTalk, onAskPhrase }: TalkControlsProps) {
  const { settings, updateSettings } = useAppSettings();
  const { status, seconds, stop, cancel } = recorder;
  const speed = settings.conversationSpeed;
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  const secondsLeft = MAX_SPEECH_SECONDS - seconds;

  const button = {
    idle: { label: 'Talk', hint: 'Tap to talk', icon: <Mic /> },
    starting: {
      label: 'Cancel',
      hint: 'Starting the microphone…',
      icon: <CircularProgress size={26} color="inherit" />,
    },
    recording: { label: 'Send', hint: 'Speak now, then tap to send', icon: <ArrowUpward /> },
  }[status];

  const press = () => {
    if (status !== 'idle') stop();
    else if (!waitingFor) onTalk();
  };

  return (
    <ControlsBar sx={{ height: CONVERSATION_CONTROLS_HEIGHT, pt: 1 }}>
      <ControlsRow>
        {status === 'idle' ? (
          <SideButton onClick={onAskPhrase} disabled={!!waitingFor}>
            How do I say…?
          </SideButton>
        ) : (
          <SideButton onClick={cancel}>Cancel</SideButton>
        )}

        {/* Not `disabled` while waiting, as that would take keyboard focus away. */}
        <TalkButton
          $recording={status === 'recording'}
          $busy={!!waitingFor}
          aria-disabled={!!waitingFor}
          aria-label={button.label}
          onClick={press}
        >
          {button.icon}
        </TalkButton>

        {status === 'recording' ? (
          <Typography
            role="timer"
            align="center"
            variant="body2"
            color={secondsLeft <= COUNTDOWN_SECONDS ? 'error' : 'text.secondary'}
            sx={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {secondsLeft <= COUNTDOWN_SECONDS
              ? `Sends in ${secondsLeft} s`
              : formatDuration(seconds)}
          </Typography>
        ) : (
          <SideButton
            onClick={() => updateSettings({ conversationSpeed: nextSpeed })}
            aria-label={`Speed ${speed}×, change to ${nextSpeed}×`}
          >
            {speed}× speed
          </SideButton>
        )}
      </ControlsRow>
      <Typography
        role="status"
        variant="caption"
        component="div"
        align="center"
        color="text.secondary"
        sx={{ mt: 0.5 }}
      >
        {waitingFor ?? button.hint}
      </Typography>
    </ControlsBar>
  );
}
