import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  ButtonBase,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import RecordVoiceOver from '@mui/icons-material/RecordVoiceOver';
import { styled } from '../../lib/styled';
import { alpha } from '../../lib/theme';
import { PageLoading } from '../../components/PageLoading';
import { ToggleLevelChip } from '../../components/LevelChip';
import { useAuthContext } from '../../contexts/AuthContext';
import { useAppSettings } from '../../contexts/AppSettingsContext';
import { useConversation } from '../../contexts/ConversationContext';
import { useIsOnline } from '../../hooks/useIsOnline';
import { useVocabulary } from '../../hooks/useReviewData';
import { pickPractisedWords } from '../../lib/practisedWords';
import {
  CONVERSATION_SCENES,
  MAX_TOPIC_LENGTH,
  situationFor,
  type Situation,
} from '../../data/conversationScenes';
import { CONVERSATION_LEVELS, type LearnerForms } from '../../types/conversation';
import { SITE_NAME } from '../../constants';
import { Notice } from './Notice';

const Section = styled(Box)(({ theme }) => ({
  padding: theme.spacing(2),
  borderRadius: theme.spacing(2),
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
}));

const SectionTitle = styled(Typography)(({ theme }) => ({
  fontWeight: 600,
  marginBottom: theme.spacing(1),
}));

const SceneGrid = styled(Box)(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: '1fr',
  gap: theme.spacing(1),
  [theme.breakpoints.up('sm')]: {
    gridTemplateColumns: 'repeat(2, 1fr)',
  },
}));

const SceneButton = styled(ButtonBase)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'flex-start',
  gap: theme.spacing(1.5),
  padding: theme.spacing(1.25, 1.5),
  borderRadius: 12,
  border: `1px solid ${theme.palette.divider}`,
  textAlign: 'left',
  transition: 'background-color 150ms ease, border-color 150ms ease',
  '&:hover, &:focus-visible': {
    backgroundColor: theme.palette.action.hover,
    borderColor: alpha(theme.palette.primary.main, 0.4),
  },
  '&.Mui-disabled': {
    opacity: 0.5,
  },
}));

const SceneIcon = styled(Box)(({ theme }) => ({
  display: 'flex',
  padding: theme.spacing(1),
  borderRadius: 10,
  backgroundColor: alpha(theme.palette.primary.main, 0.1),
  color: theme.palette.primary.main,
}));

const FORMS: { value: LearnerForms; label: string; examples: string }[] = [
  { value: 'feminine', label: 'Feminine', examples: 'zrobiłam · pani' },
  { value: 'masculine', label: 'Masculine', examples: 'zrobiłem · pan' },
];

/** Where the learner chooses what to talk about, which starts the conversation. */
export function SetupView() {
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const { settings, updateSettings, loading } = useAppSettings();
  const { start } = useConversation();
  const { words, progress } = useVocabulary();
  const isOnline = useIsOnline();
  const [ownTopic, setOwnTopic] = useState('');
  const [askForForms, setAskForForms] = useState(false);
  const formsRef = useRef<HTMLDivElement>(null);

  const { conversationLevel: level, conversationForms: forms } = settings;
  const canStart = !!user && isOnline;

  const begin = ({ title, partnerName, partner, scene }: Situation) => {
    if (!forms) {
      setAskForForms(true);
      formsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const practised = pickPractisedWords(words, Object.values(progress.stores));
    start({
      title,
      partnerName,
      setup: { scene, partner, level, forms, words: practised },
    });
  };

  const beginOwnTopic = (event: FormEvent) => {
    event.preventDefault();
    const topic = ownTopic.trim();
    if (topic) begin(situationFor(topic));
  };

  if (loading) return <PageLoading />;

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1.5} alignItems="center">
        <RecordVoiceOver color="primary" />
        <Box>
          <Typography variant="h6" component="h1" fontWeight={700}>
            Conversation
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Practise speaking with an AI partner who answers aloud. Take as long as you need for
            each turn. Nobody corrects you until the end.
          </Typography>
        </Box>
      </Stack>

      {!user ? (
        <Notice
          severity="info"
          action={
            <Button color="inherit" size="small" onClick={() => navigate('/login')}>
              Sign in
            </Button>
          }
        >
          Sign in to have a conversation.
        </Notice>
      ) : (
        !isOnline && (
          <Notice severity="info">You&apos;re offline. Conversations need a connection.</Notice>
        )
      )}

      <Section>
        <SectionTitle variant="subtitle2">Your level</SectionTitle>
        <Stack direction="row" spacing={0.5} role="group" aria-label="Your level">
          {CONVERSATION_LEVELS.map((option) => (
            <ToggleLevelChip
              key={option}
              label={option}
              $level={option}
              $active={option === level}
              aria-pressed={option === level}
              onClick={() => updateSettings({ conversationLevel: option })}
            />
          ))}
        </Stack>

        <SectionTitle variant="subtitle2" sx={{ mt: 2 }}>
          How you talk about yourself
        </SectionTitle>
        <ToggleButtonGroup
          ref={formsRef}
          exclusive
          fullWidth
          size="small"
          value={forms ?? null}
          onChange={(_, value: LearnerForms | null) => {
            if (value) updateSettings({ conversationForms: value });
          }}
          aria-label="How you talk about yourself"
        >
          {FORMS.map(({ value, label, examples }) => (
            <ToggleButton key={value} value={value} sx={{ display: 'block', lineHeight: 1.4 }}>
              {label}
              <Typography variant="caption" component="div" color="text.secondary">
                {examples}
              </Typography>
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {askForForms && !forms && (
          <Typography variant="body2" color="error" role="alert" sx={{ mt: 1 }}>
            Choose one first, so your partner knows how to address you.
          </Typography>
        )}
      </Section>

      <Section>
        <SectionTitle variant="subtitle2">Pick a situation to start</SectionTitle>
        <SceneGrid>
          {CONVERSATION_SCENES.map((scene) => (
            <SceneButton key={scene.id} disabled={!canStart} onClick={() => begin(scene)}>
              <SceneIcon>
                <scene.icon fontSize="small" />
              </SceneIcon>
              <Box sx={{ minWidth: 0 }}>
                <Typography fontWeight={600} lineHeight={1.3}>
                  {scene.title}
                </Typography>
                <Typography variant="body2" color="text.secondary" lineHeight={1.35}>
                  {scene.description}
                </Typography>
              </Box>
            </SceneButton>
          ))}
        </SceneGrid>

        <Stack component="form" direction="row" spacing={1} sx={{ mt: 2 }} onSubmit={beginOwnTopic}>
          <TextField
            fullWidth
            size="small"
            label="Or anything else"
            placeholder="What my last lesson was about: asking the way"
            value={ownTopic}
            onChange={(event) => setOwnTopic(event.target.value)}
            slotProps={{ htmlInput: { maxLength: MAX_TOPIC_LENGTH } }}
          />
          <Button type="submit" variant="contained" disabled={!canStart || !ownTopic.trim()}>
            Start
          </Button>
        </Stack>
      </Section>

      <Typography variant="caption" color="text.secondary">
        What you say is sent to OpenAI to be written down and answered. {SITE_NAME} doesn&apos;t
        keep the recording or the conversation.
      </Typography>
    </Stack>
  );
}
