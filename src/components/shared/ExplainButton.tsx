import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { TooltipIconButton } from './TranslationTooltipBody';
import {
  useExplainTranslation,
  type ExplainTarget,
} from '../../contexts/ExplainTranslationContext';
import { canExplain } from '../../lib/explainTranslation';
import { explainWords } from '../../lib/explainText';
import { useIsOnline } from '../../hooks/useIsOnline';

interface ExplainButtonProps {
  text: string | null;
  /** The sentence around `text`, read when the button is pressed. */
  getContext: () => string | undefined;
  translation: string | null;
  iconSize: number;
  /** Closes the tooltip, which the sheet replaces. */
  onOpen: () => void;
}

/**
 * "More about this word" in the tap and selection tooltips. Hidden for guests and for
 * more than six words; disabled offline unless the explanation was saved on this device.
 */
export function ExplainButton({
  text,
  getContext,
  translation,
  iconSize,
  onOpen,
}: ExplainButtonProps) {
  const explain = useExplainTranslation();
  const isOnline = useIsOnline();
  if (!explain || !canExplain(text)) return null;

  const what = explainWords(text).length === 1 ? 'word' : 'phrase';
  const target = (): ExplainTarget => ({ text, context: getContext(), translation });
  const available = isOnline || explain.isSaved(target());
  const label = available
    ? `More about this ${what}`
    : `More about this ${what} (needs a connection)`;

  return (
    <TooltipIconButton
      size="small"
      aria-label={label}
      title={label}
      disabled={!available}
      onClick={() => {
        explain.openExplanation(target());
        onOpen();
      }}
      sx={{ '&.Mui-disabled': { color: 'tooltip.muted' } }}
    >
      <InfoOutlinedIcon sx={{ fontSize: iconSize }} />
    </TooltipIconButton>
  );
}
