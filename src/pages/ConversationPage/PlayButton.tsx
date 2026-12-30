import PlayArrow from '@mui/icons-material/PlayArrow';
import Stop from '@mui/icons-material/Stop';
import { BoxIconButton } from '../../components/BoxIconButton';
import { useConversation } from '../../contexts/ConversationContext';

interface PlayButtonProps {
  url: string;
  disabled?: boolean;
}

/** Plays a line from the start, or stops it. */
export function PlayButton({ url, disabled }: PlayButtonProps) {
  const { player } = useConversation();
  const isPlaying = player.playingUrl === url;

  return (
    <BoxIconButton
      size="small"
      active={isPlaying}
      disabled={disabled}
      onClick={() => (isPlaying ? player.stop() : player.play(url))}
      aria-label={isPlaying ? 'Stop' : 'Listen'}
    >
      {isPlaying ? <Stop fontSize="small" /> : <PlayArrow fontSize="small" />}
    </BoxIconButton>
  );
}
