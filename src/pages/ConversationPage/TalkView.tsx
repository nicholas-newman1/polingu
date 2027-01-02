import { useEffect, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import Replay from '@mui/icons-material/Replay';
import { styled } from '../../lib/styled';
import { CONVERSATION_CONTROLS_HEIGHT, HEADER_HEIGHT } from '../../constants/layout';
import { useConversation } from '../../contexts/ConversationContext';
import { useRecorder } from '../../hooks/useRecorder';
import { useIsOnline } from '../../hooks/useIsOnline';
import { pauseOtherAudio } from '../../lib/audio/audioModeBus';
import {
  hasSpoken,
  type ConversationState,
  type ConversationTopic,
} from '../../lib/conversationState';
import { LearnerBubble, LineToLearn, PartnerBubble, WaitingBubble } from './Bubbles';
import { Notice } from './Notice';
import { PhraseDialog } from './PhraseDialog';
import { SaveSentenceButton } from './SaveSentenceButton';
import { TalkControls } from './TalkControls';

/** Stays under the app's header as the lines scroll past, to keep Finish within reach. */
const TopRow = styled(Box)(({ theme }) => ({
  position: 'sticky',
  top: HEADER_HEIGHT,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(2),
  padding: theme.spacing(1, 0),
  margin: theme.spacing(-1, 0, 1),
  backgroundColor: theme.palette.background.default,
}));

const Lines = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1.5),
  // Clears the controls and the quick add button above them.
  paddingBottom: CONVERSATION_CONTROLS_HEIGHT + 24,
}));

const PhraseBox = styled(Box)(({ theme }) => ({
  position: 'relative',
  padding: theme.spacing(1.5, 5, 1, 1.5),
  borderRadius: 12,
  border: `1px dashed ${theme.palette.divider}`,
}));

function describeWait({ waitingFor, lines }: ConversationState): string | null {
  switch (waitingFor) {
    case 'transcribe':
      return 'Writing down what you said…';
    case 'reply':
      return lines.length ? 'Waiting for an answer…' : 'Setting the scene…';
    default:
      return null;
  }
}

/** Brings the latest line, or whatever took its place, above the controls once it is there. */
const scrollToEnd = () =>
  requestAnimationFrame(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })
  );

/** The conversation itself: what was said so far, and the microphone. */
export function TalkView({ topic }: { topic: ConversationTopic }) {
  const { conversation, player, sendSpeech, retry, takeBack, dismissPhrase, finish } =
    useConversation();
  const { lines, waitingFor, failure, nothingHeard, ended, phrase } = conversation;
  const recorder = useRecorder(sendSpeech);
  const isOnline = useIsOnline();
  const [askingPhrase, setAskingPhrase] = useState(false);

  const isRecording = recorder.status !== 'idle';
  const spoken = hasSpoken(lines);
  // What is being said or written down isn't among the lines yet, so a recap would miss it.
  const midTurn = isRecording || waitingFor === 'transcribe';
  // The turn it would take back is then the one before, which went well.
  const recordingFailed = nothingHeard || !!recorder.error || failure?.step === 'transcribe';
  const canTakeBack = spoken && !midTurn && !recordingFailed;

  // The bar that could pause a listening session makes way for the microphone.
  useEffect(() => pauseOtherAudio(), []);

  useEffect(() => {
    const frame = scrollToEnd();
    return () => cancelAnimationFrame(frame);
  }, [lines.length, waitingFor, failure, nothingHeard, phrase, recorder.error]);

  const talk = () => {
    // Otherwise the microphone would pick up the partner too.
    player.stop();
    recorder.start();
  };

  return (
    <>
      <TopRow>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h1" fontWeight={700} lineHeight={1.3} noWrap>
            {topic.title}
          </Typography>
          <Typography variant="body2" color="text.secondary" noWrap>
            {topic.partnerName}
          </Typography>
        </Box>
        <Button variant="outlined" size="small" disabled={midTurn} onClick={finish}>
          {spoken ? 'Finish' : 'Leave'}
        </Button>
      </TopRow>

      <Lines>
        <Box role="log" aria-label="Conversation" sx={{ display: 'contents' }}>
          {lines.map((line, i) =>
            line.role === 'partner' ? (
              <PartnerBubble
                key={i}
                line={line}
                playDisabled={isRecording}
                onExpand={i === lines.length - 1 ? scrollToEnd : undefined}
              />
            ) : (
              <LearnerBubble key={i} text={line.text} />
            )
          )}
        </Box>
        {waitingFor && <WaitingBubble side={waitingFor === 'transcribe' ? 'learner' : 'partner'} />}

        {canTakeBack && (
          <Button
            size="small"
            color="inherit"
            startIcon={<Replay />}
            onClick={takeBack}
            sx={{ alignSelf: 'flex-end', color: 'text.secondary' }}
          >
            Say it again
          </Button>
        )}

        {!spoken && lines.length > 0 && (
          <Typography variant="body2" color="text.secondary">
            Listen, then answer aloud. If you don&apos;t know a word, say it in English.
          </Typography>
        )}

        {phrase && (
          <PhraseBox role="group" aria-label="How to say it">
            <LineToLearn line={phrase} playDisabled={isRecording}>
              <SaveSentenceButton
                polish={phrase.polish}
                english={phrase.english}
                level={topic.setup.level}
              />
            </LineToLearn>
            <IconButton
              size="small"
              onClick={dismissPhrase}
              aria-label="Dismiss"
              sx={{ position: 'absolute', top: 6, right: 6 }}
            >
              <Close fontSize="small" />
            </IconButton>
          </PhraseBox>
        )}

        {ended && !midTurn && (
          <Notice
            severity="success"
            action={
              <Button color="inherit" size="small" onClick={finish}>
                See the recap
              </Button>
            }
          >
            You&apos;ve both said goodbye.
          </Notice>
        )}
        {nothingHeard && !isRecording && (
          <Notice severity="info">Nothing was heard. Tap the microphone and say it again.</Notice>
        )}
        {recorder.error && <Notice severity="warning">{recorder.error}</Notice>}
        {failure && !isRecording && (
          <Notice
            severity="warning"
            action={
              failure.canRetry && (
                <Button color="inherit" size="small" onClick={retry}>
                  Try again
                </Button>
              )
            }
          >
            {failure.message}
          </Notice>
        )}
      </Lines>

      <TalkControls
        recorder={recorder}
        waitingFor={
          describeWait(conversation) ??
          (isOnline || isRecording ? null : "You're offline. Connect to go on talking.")
        }
        onTalk={talk}
        onAskPhrase={() => setAskingPhrase(true)}
      />
      <PhraseDialog open={askingPhrase} onClose={() => setAskingPhrase(false)} />
    </>
  );
}
