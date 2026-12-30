import { useState, type ReactNode } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { styled } from '../../lib/styled';
import { alpha } from '../../lib/theme';
import { renderTappableText } from '../../lib/renderTappableText';
import { useConversation } from '../../contexts/ConversationContext';
import type { SpokenLine } from '../../types/conversation';
import { PlayButton } from './PlayButton';

const Bubble = styled(Box)<{ $side: 'partner' | 'learner' }>(({ theme, $side }) => ({
  maxWidth: '85%',
  width: 'fit-content',
  padding: theme.spacing(1.25, 1.75),
  borderRadius: 18,
  overflowWrap: 'anywhere',
  ...($side === 'partner'
    ? {
        alignSelf: 'flex-start',
        borderBottomLeftRadius: 4,
        backgroundColor: theme.palette.action.hover,
      }
    : {
        alignSelf: 'flex-end',
        borderBottomRightRadius: 4,
        backgroundColor: alpha(theme.palette.primary.main, 0.12),
      }),
}));

const PolishText = styled(Box)({
  fontSize: '1.15rem',
  lineHeight: 1.5,
  fontWeight: 500,
});

const BAR_HEIGHTS = [8, 14, 20, 12, 22, 16, 9, 18, 24, 13, 19, 10, 15, 7];

const Bars = styled(Box)<{ $moving: boolean }>(({ theme, $moving }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  height: 26,
  '@keyframes speak': {
    '50%': { transform: 'scaleY(0.45)' },
  },
  '& span': {
    width: 3,
    borderRadius: 2,
    backgroundColor: $moving ? theme.palette.primary.main : theme.palette.text.disabled,
    animation: $moving ? 'speak 0.7s ease-in-out infinite' : 'none',
    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
  },
}));

/** Stands in for a line's text until the learner asks to see it. */
function VoiceBars({ moving }: { moving: boolean }) {
  return (
    <Bars $moving={moving} aria-hidden="true">
      {BAR_HEIGHTS.map((height, i) => (
        <span key={i} style={{ height, animationDelay: `${(i % 5) * -0.13}s` }} />
      ))}
    </Bars>
  );
}

const TextButton = styled(Button)(({ theme }) => ({
  minWidth: 0,
  padding: theme.spacing(0.25, 0.75),
  marginLeft: theme.spacing(-0.75),
  fontSize: '0.8rem',
  color: theme.palette.text.secondary,
}));

interface PartnerBubbleProps {
  line: SpokenLine;
  /** Shows the Polish and the English from the start, for reading back. */
  readable?: boolean;
  playDisabled?: boolean;
  /** Called when the bubble grows, as more of the line is shown. */
  onExpand?: () => void;
}

/** What the partner said. Its text stays hidden until asked for, so the learner listens first. */
export function PartnerBubble({
  line,
  readable = false,
  playDisabled,
  onExpand,
}: PartnerBubbleProps) {
  const { player } = useConversation();
  const { polish, english, audioUrl } = line;
  // A line without sound can only be read.
  const [showPolish, setShowPolish] = useState(readable || !audioUrl);
  const [showEnglish, setShowEnglish] = useState(readable);

  const showMore = () => {
    if (showPolish) setShowEnglish(true);
    else setShowPolish(true);
    onExpand?.();
  };

  return (
    <Bubble $side="partner">
      <Box sx={{ display: 'flex', alignItems: showPolish ? 'flex-start' : 'center', gap: 1.25 }}>
        {audioUrl && <PlayButton url={audioUrl} disabled={playDisabled} />}
        {showPolish ? (
          <PolishText lang="pl">
            {renderTappableText(polish, { sentenceContext: polish })}
          </PolishText>
        ) : (
          <VoiceBars moving={player.playingUrl === audioUrl} />
        )}
      </Box>
      {showEnglish ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {english}
        </Typography>
      ) : (
        <Box sx={{ mt: 0.5 }}>
          <TextButton onClick={showMore}>{showPolish ? 'Show English' : 'Show text'}</TextButton>
        </Box>
      )}
    </Bubble>
  );
}

export function LearnerBubble({ text }: { text: string }) {
  return (
    <Bubble $side="learner">
      <PolishText lang="pl">{text}</PolishText>
    </Bubble>
  );
}

const Dots = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  height: 24,
  '@keyframes wait': {
    '0%, 60%, 100%': { opacity: 0.25 },
    '30%': { opacity: 0.9 },
  },
  '& span': {
    width: 7,
    height: 7,
    borderRadius: '50%',
    backgroundColor: theme.palette.text.secondary,
    animation: 'wait 1.2s ease-in-out infinite',
    '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.5 },
  },
}));

/** Where the next line will be. The controls say what is being waited for. */
export function WaitingBubble({ side }: { side: 'partner' | 'learner' }) {
  return (
    <Bubble $side={side} aria-hidden="true">
      <Dots>
        {[0, 1, 2].map((i) => (
          <span key={i} style={{ animationDelay: `${i * 0.18}s` }} />
        ))}
      </Dots>
    </Bubble>
  );
}

/** A Polish line to say or remember, with its sound and its meaning. */
export function LineToLearn({
  line,
  playDisabled,
  children,
}: {
  line: SpokenLine;
  playDisabled?: boolean;
  children?: ReactNode;
}) {
  const { polish, english, audioUrl } = line;
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
      {audioUrl && <PlayButton url={audioUrl} disabled={playDisabled} />}
      <Box sx={{ minWidth: 0 }}>
        <PolishText lang="pl">{renderTappableText(polish, { sentenceContext: polish })}</PolishText>
        <Typography variant="body2" color="text.secondary">
          {english}
        </Typography>
        {children}
      </Box>
    </Box>
  );
}
