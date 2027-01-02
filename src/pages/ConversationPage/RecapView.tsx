import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { styled } from '../../lib/styled';
import { alpha } from '../../lib/theme';
import { useConversation } from '../../contexts/ConversationContext';
import { recentHistory } from '../../lib/conversation';
import type { ConversationTopic } from '../../lib/conversationState';
import type { Correction } from '../../types/conversation';
import { NeedsConnection } from '../../components/NeedsConnection';
import { LearnerBubble, LineToLearn, PartnerBubble } from './Bubbles';
import { SaveSentenceButton } from './SaveSentenceButton';

const Card = styled(Box)(({ theme }) => ({
  padding: theme.spacing(2),
  borderRadius: theme.spacing(2),
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
})) as typeof Box;

const PraiseCard = styled(Card)(({ theme }) => ({
  backgroundColor: alpha(theme.palette.success.main, 0.08),
  borderColor: alpha(theme.palette.success.main, 0.3),
}));

const Heading = styled(Typography)(({ theme }) => ({
  fontWeight: 700,
  marginTop: theme.spacing(1),
})) as typeof Typography;

function CorrectionCard({
  correction,
  level,
}: {
  correction: Correction;
  level: ConversationTopic['setup']['level'];
}) {
  const { said, why, polish, english } = correction;
  return (
    <Card component="li">
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        You said: <span lang="pl">{said}</span>
      </Typography>
      <LineToLearn line={correction}>
        <Typography variant="body2" sx={{ mt: 1 }}>
          {why}
        </Typography>
        <Box sx={{ mt: 0.5 }}>
          <SaveSentenceButton polish={polish} english={english} level={level} />
        </Box>
      </LineToLearn>
    </Card>
  );
}

/** Looks back at the conversation: what went well, and what to say differently next time. */
export function RecapView({ topic }: { topic: ConversationTopic }) {
  const { conversation, start, retry, goOn, reset } = useConversation();
  const { recap, failure, lines } = conversation;

  if (failure) {
    return (
      <Stack spacing={2}>
        <Alert severity="warning">{failure.message}</Alert>
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
          {failure.canRetry && (
            <Button variant="contained" onClick={retry}>
              Try again
            </Button>
          )}
          <Button variant="outlined" onClick={goOn}>
            Back to the conversation
          </Button>
          <Button onClick={reset}>New conversation</Button>
        </Stack>
      </Stack>
    );
  }

  if (!recap) {
    return (
      <Stack alignItems="center" spacing={2} sx={{ py: 8 }} role="status">
        <CircularProgress />
        <Typography color="text.secondary">Looking back at your conversation…</Typography>
      </Stack>
    );
  }

  const { wentWell, corrections } = recap;
  const wasCut = recentHistory(lines).length < lines.length;
  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h6" component="h1" fontWeight={700} lineHeight={1.3}>
          Your recap
        </Typography>
        <Typography variant="body2" color="text.secondary" noWrap>
          {topic.title}
        </Typography>
        {wasCut && (
          <Typography variant="body2" color="text.secondary">
            You talked for so long that this only covers the last part.
          </Typography>
        )}
      </Box>

      <PraiseCard>
        <Typography variant="subtitle2" component="h2" color="success.main" fontWeight={700}>
          What went well
        </Typography>
        <Typography>{wentWell}</Typography>
      </PraiseCard>

      {corrections.length > 0 ? (
        <>
          <Heading variant="subtitle1" component="h2">
            What a Polish speaker would say
          </Heading>
          <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {corrections.map((correction, i) => (
              <CorrectionCard key={i} correction={correction} level={topic.setup.level} />
            ))}
          </Stack>
        </>
      ) : (
        <Typography>There&apos;s nothing a Polish speaker would say differently.</Typography>
      )}

      <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
        <NeedsConnection>
          <Button variant="contained" onClick={() => start(topic)}>
            Same situation again
          </Button>
        </NeedsConnection>
        <Button variant="outlined" onClick={reset}>
          New conversation
        </Button>
      </Stack>

      <Heading variant="subtitle1" component="h2">
        The whole conversation
      </Heading>
      <Stack spacing={1.5}>
        {lines.map((line, i) =>
          line.role === 'partner' ? (
            <PartnerBubble key={i} line={line} readable />
          ) : (
            <LearnerBubble key={i} text={line.text} />
          )
        )}
      </Stack>
    </Stack>
  );
}
