import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  Divider,
  IconButton,
  InputBase,
  Stack,
  Typography,
  styled,
} from '@mui/material';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { alpha } from '../lib/theme';
import { useProgressStats, type AllProgressStats } from '../hooks/useProgressStats';
import { useSyncProps } from '../hooks/useSyncProps';
import type { SessionReviewStats } from '../lib/reviewSession/sessionQueue';
import { DIRECTION_ROUTES, otherDirection } from '../lib/reviewSession/directions';
import type { TranslationDirection } from '../types/common';
import { CelebrationHero, SessionRecap } from './SessionRecap';

const CardWrapper = styled(Box)({
  width: '100%',
  maxWidth: 420,
  margin: '0 auto',
});

const CardGlow = styled(Box)({
  position: 'absolute',
  inset: -12,
  borderRadius: 16,
  filter: 'blur(24px)',
  opacity: 0.2,
});

const SuccessCardGlow = styled(CardGlow)(({ theme }) => ({
  background: `linear-gradient(135deg, ${theme.palette.success.main}, ${theme.palette.secondary.main}, ${theme.palette.success.main})`,
}));

const StyledCard = styled(Card)(({ theme }) => ({
  position: 'relative',
  padding: theme.spacing(3),
  backgroundColor: alpha(theme.palette.background.paper, 0.95),
  [theme.breakpoints.up('sm')]: {
    padding: theme.spacing(4),
  },
}));

const DirectionButton = styled(Button)(({ theme }) => ({
  backgroundColor: theme.palette.primary.main,
  '&:hover': {
    backgroundColor: theme.palette.primary.dark,
  },
}));

const FeatureButton = styled(Button)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  backgroundColor: alpha(theme.palette.primary.main, 0.1),
  color: theme.palette.primary.main,
  '&:hover': {
    backgroundColor: alpha(theme.palette.primary.main, 0.2),
  },
}));

const ActionRow = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  padding: theme.spacing(1.25, 1.5),
  borderRadius: Number(theme.shape.borderRadius) * 1.5,
  backgroundColor: alpha(theme.palette.background.default, 0.6),
  border: `1px solid ${alpha(theme.palette.divider, 0.25)}`,
  gap: theme.spacing(1),
  transition: 'border-color 0.2s',
  '&:hover': {
    borderColor: alpha(theme.palette.divider, 0.5),
  },
}));

const StepperButton = styled(IconButton)(({ theme }) => ({
  width: 28,
  height: 28,
  borderRadius: theme.shape.borderRadius,
  backgroundColor: alpha(theme.palette.action.active, 0.06),
  '&:hover': {
    backgroundColor: alpha(theme.palette.action.active, 0.14),
  },
  '& .MuiSvgIcon-root': {
    fontSize: '1rem',
  },
}));

const GoButton = styled(IconButton)(({ theme }) => ({
  width: 34,
  height: 34,
  borderRadius: Number(theme.shape.borderRadius) * 1.5,
  backgroundColor: alpha(theme.palette.primary.main, 0.1),
  color: theme.palette.primary.main,
  '&:hover': {
    backgroundColor: alpha(theme.palette.primary.main, 0.2),
  },
  '& .MuiSvgIcon-root': {
    fontSize: '1.25rem',
  },
}));

const CountInput = styled(InputBase)(({ theme }) => ({
  width: 40,
  '& input': {
    textAlign: 'center',
    fontWeight: 600,
    fontFamily: '"JetBrains Mono", monospace',
    fontSize: '0.85rem',
    padding: theme.spacing(0.25, 0),
    MozAppearance: 'textfield',
    '&::-webkit-outer-spin-button, &::-webkit-inner-spin-button': {
      WebkitAppearance: 'none',
      margin: 0,
    },
  },
}));

const CountBadge = styled(Box)(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 20,
  height: 20,
  padding: '0 6px',
  borderRadius: 10,
  fontSize: '0.75rem',
  fontWeight: 600,
  backgroundColor: alpha(theme.palette.common.white, 0.2),
  marginLeft: theme.spacing(1),
}));

const FeatureCountBadge = styled(CountBadge)(({ theme }) => ({
  backgroundColor: alpha(theme.palette.primary.main, 0.15),
  color: theme.palette.primary.main,
}));

function useEditableCount(value: number, setValue: (n: number) => void) {
  const [draft, setDraft] = useState(String(value));
  useSyncProps({ value }, () => setDraft(String(value)));

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === '' || /^\d+$/.test(raw)) {
      setDraft(raw);
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed) && parsed >= 1) setValue(parsed);
    }
  };

  const onBlur = () => {
    const parsed = parseInt(draft, 10);
    const clamped = isNaN(parsed) || parsed < 1 ? 1 : parsed;
    setValue(clamped);
    setDraft(String(clamped));
  };

  return { draft, onChange, onBlur };
}

export type FeatureType = 'vocabulary' | 'sentences' | 'conjugation' | 'declension' | 'aspectPairs';

const FEATURES: Array<{ feature: FeatureType; label: string; path: string }> = [
  { feature: 'vocabulary', label: 'Vocabulary', path: '/vocabulary' },
  { feature: 'declension', label: 'Declension', path: '/declension' },
  { feature: 'conjugation', label: 'Conjugation', path: '/conjugation' },
  { feature: 'sentences', label: 'Sentences', path: '/sentences' },
  { feature: 'aspectPairs', label: 'Aspect Pairs', path: '/aspect-pairs' },
];

/** Cards due in one direction, for the features studied in both. */
const DUE_BY_DIRECTION: Partial<
  Record<FeatureType, (stats: AllProgressStats, direction: TranslationDirection) => number>
> = {
  vocabulary: (stats, direction) => stats.vocabularyByDirection[direction].due,
  sentences: (stats, direction) => stats.sentencesByDirection[direction].total.due,
  conjugation: (stats, direction) => stats.conjugationByDirection[direction].due,
};

interface FinishedStateProps {
  currentFeature: FeatureType;
  /** The direction just studied, for features with two; the other one is offered next. */
  direction?: TranslationDirection;

  // Session summary from cards just reviewed
  sessionStats?: SessionReviewStats;

  // Existing practice ahead / learn extra functionality
  practiceAheadCount: number;
  setPracticeAheadCount: (count: number) => void;
  extraNewCardsCount: number;
  setExtraNewCardsCount: (count: number) => void;
  onPracticeAhead: () => void;
  onLearnExtra: () => void;
}

export function FinishedState({
  currentFeature,
  direction,
  sessionStats,
  practiceAheadCount,
  setPracticeAheadCount,
  extraNewCardsCount,
  setExtraNewCardsCount,
  onPracticeAhead,
  onLearnExtra,
}: FinishedStateProps) {
  const extraNew = useEditableCount(extraNewCardsCount, setExtraNewCardsCount);
  const practiceAhead = useEditableCount(practiceAheadCount, setPracticeAheadCount);

  const navigate = useNavigate();
  const progressStats = useProgressStats();

  const currentPath = FEATURES.find((f) => f.feature === currentFeature)?.path;
  const other = direction && otherDirection(direction);
  const otherDirectionDueCount = other && DUE_BY_DIRECTION[currentFeature]?.(progressStats, other);
  const hasOtherDirection = !!other && !!otherDirectionDueCount;
  const featuresWithDue = FEATURES.filter((f) => f.feature !== currentFeature)
    .map((f) => ({ ...f, dueCount: progressStats[f.feature].due }))
    .filter((f) => f.dueCount > 0)
    .slice(0, 2);
  const hasOtherFeatures = featuresWithDue.length > 0;
  const hasNextActions = hasOtherDirection || hasOtherFeatures;
  const justCompletedSession = Boolean(sessionStats && sessionStats.reviewed > 0);

  return (
    <CardWrapper className="animate-fade-up">
      <Box sx={{ position: 'relative' }}>
        <SuccessCardGlow className="card-glow" />
        <StyledCard>
          {/* Header */}
          <Box sx={{ textAlign: 'center', mb: justCompletedSession ? 2.5 : 3 }}>
            <CelebrationHero celebrate={justCompletedSession} />
            <Typography variant="h5" sx={{ fontWeight: 400, mb: 0.5 }}>
              {hasNextActions ? "What's next?" : 'All done!'}
            </Typography>
            <Typography variant="body2" color="text.disabled">
              {hasNextActions ? 'You finished this section' : 'Come back tomorrow for more drills'}
            </Typography>
          </Box>

          <SessionRecap stats={sessionStats} />

          {/* Primary CTA: Switch direction */}
          {hasOtherDirection && (
            <DirectionButton
              fullWidth
              size="large"
              variant="contained"
              startIcon={<SwapHorizIcon />}
              onClick={() => navigate(`${currentPath}/${DIRECTION_ROUTES[other].route}`)}
              sx={{ mb: 2 }}
            >
              Switch to {DIRECTION_ROUTES[other].label}
              <CountBadge>{otherDirectionDueCount}</CountBadge>
            </DirectionButton>
          )}

          {/* Secondary CTAs: Other features */}
          {hasOtherFeatures && (
            <Stack
              direction="row"
              spacing={1}
              sx={{ mb: hasNextActions ? 2 : 0, flexWrap: 'wrap', gap: 1 }}
            >
              {featuresWithDue.map((feature) => (
                <FeatureButton
                  key={feature.feature}
                  variant="contained"
                  size="medium"
                  onClick={() => navigate(feature.path)}
                  disableElevation
                >
                  {feature.label}
                  <FeatureCountBadge>{feature.dueCount}</FeatureCountBadge>
                </FeatureButton>
              ))}
            </Stack>
          )}

          {/* Divider before tertiary options */}
          {hasNextActions && (
            <Divider sx={{ my: 2 }}>
              <Typography variant="caption" color="text.disabled">
                or stay here
              </Typography>
            </Divider>
          )}

          {/* Actions: learn new / review early */}
          <Stack spacing={1}>
            <ActionRow>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" fontWeight={500} noWrap>
                  Learn new
                </Typography>
                <Typography variant="caption" color="text.disabled" noWrap>
                  Cards you haven't seen
                </Typography>
              </Box>
              <StepperButton
                size="small"
                aria-label="Fewer new cards"
                onClick={() => setExtraNewCardsCount(Math.max(1, extraNewCardsCount - 1))}
                disabled={extraNewCardsCount <= 1}
              >
                <RemoveIcon />
              </StepperButton>
              <CountInput
                value={extraNew.draft}
                onChange={extraNew.onChange}
                onBlur={extraNew.onBlur}
                inputProps={{
                  inputMode: 'numeric',
                  pattern: '[0-9]*',
                  'aria-label': 'Number of new cards',
                }}
              />
              <StepperButton
                size="small"
                aria-label="More new cards"
                onClick={() => setExtraNewCardsCount(extraNewCardsCount + 1)}
              >
                <AddIcon />
              </StepperButton>
              <GoButton size="small" aria-label="Start learning new cards" onClick={onLearnExtra}>
                <PlayArrowRoundedIcon />
              </GoButton>
            </ActionRow>

            <ActionRow>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" fontWeight={500} noWrap>
                  Review early
                </Typography>
                <Typography variant="caption" color="text.disabled" noWrap>
                  Practice before they're due
                </Typography>
              </Box>
              <StepperButton
                size="small"
                aria-label="Fewer cards to review early"
                onClick={() => setPracticeAheadCount(Math.max(1, practiceAheadCount - 1))}
                disabled={practiceAheadCount <= 1}
              >
                <RemoveIcon />
              </StepperButton>
              <CountInput
                value={practiceAhead.draft}
                onChange={practiceAhead.onChange}
                onBlur={practiceAhead.onBlur}
                inputProps={{
                  inputMode: 'numeric',
                  pattern: '[0-9]*',
                  'aria-label': 'Number of cards to review early',
                }}
              />
              <StepperButton
                size="small"
                aria-label="More cards to review early"
                onClick={() => setPracticeAheadCount(practiceAheadCount + 1)}
              >
                <AddIcon />
              </StepperButton>
              <GoButton size="small" aria-label="Start reviewing early" onClick={onPracticeAhead}>
                <PlayArrowRoundedIcon />
              </GoButton>
            </ActionRow>
          </Stack>
        </StyledCard>
      </Box>
    </CardWrapper>
  );
}
