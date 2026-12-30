import { useEffect, useMemo, useState } from 'react';
import { Box, Chip, Stack } from '@mui/material';
import { styled } from '../../../lib/styled';
import { FlashcardShell, type ReviewFlashcardProps } from '../../../components/FlashcardShell';
import { AudioButton } from '../../../components/AudioButton';
import { HidePolishButton } from '../../../components/HidePolishButton';
import { HiddenPolishPlaceholder } from '../../../components/HiddenPolishPlaceholder';
import { renderTappableText } from '../../../lib/renderTappableText';
import type { Sentence, CEFRLevel } from '../../../types/sentences';
import type { TranslationDirection } from '../../../types/common';
import { useAudioPlayer } from '../../../hooks/useAudioPlayer';
import { useSpeechPlayer } from '../../../hooks/useSpeechPlayer';
import { useAppSettings } from '../../../contexts/AppSettingsContext';
import { useConfirm } from '../../../hooks/useConfirm';
import { CompareButtons, SpeakFirstActions, SpeakFirstToggle } from './SpeakFirst';

interface SentenceFlashcardProps extends ReviewFlashcardProps {
  sentence: Sentence;
  direction: TranslationDirection;
  canEdit?: boolean;
  onDelete?: () => void;
  onUpdateTranslation?: (word: string, translation: string) => void;
}

const LevelChip = styled(Chip)<{ $level: CEFRLevel }>(({ theme, $level }) => ({
  backgroundColor: theme.palette.levels[$level],
  color: theme.palette.common.white,
  fontWeight: 600,
  fontSize: '0.7rem',
  height: 22,
}));

const TagChip = styled(Chip)(({ theme }) => ({
  height: 22,
  fontSize: '0.7rem',
  backgroundColor: theme.palette.action.hover,
  color: theme.palette.text.secondary,
}));

const SentenceText = styled(Box)(({ theme }) => ({
  fontSize: '1.35rem',
  lineHeight: 1.6,
  fontWeight: 400,
  color: theme.palette.text.primary,
  [theme.breakpoints.down('sm')]: {
    fontSize: '1.15rem',
  },
}));

const AnswerTextBox = styled(Box)(({ theme }) => ({
  fontSize: '1.25rem',
  lineHeight: 1.5,
  fontWeight: 500,
  color: theme.palette.text.primary,
  [theme.breakpoints.down('sm')]: {
    fontSize: '1.1rem',
  },
}));

export function SentenceFlashcard({
  sentence,
  direction,
  isViewingHistory = false,
  canEdit = false,
  onDelete,
  onUpdateTranslation,
  ...shellProps
}: SentenceFlashcardProps) {
  const [revealed, setRevealed] = useState(isViewingHistory);
  const { settings } = useAppSettings();
  const hidePolish = settings.hidePolishText;
  const { confirm, confirmDialog } = useConfirm();

  const isPolishToEnglish = direction === 'pl-to-en';

  const { isPlaying, toggleAudio, stopAudio, hasAudio } = useAudioPlayer({
    audioUrl: sentence.audioUrl,
    cardId: sentence.id,
    autoPlayOnMount: isPolishToEnglish,
    autoPlayOnReveal: !isPolishToEnglish,
    revealed,
  });

  // The learner's recording of their answer, which never leaves the device.
  const [spokenUrl, setSpokenUrl] = useState<string | null>(null);
  const spokenPlayer = useSpeechPlayer();
  useEffect(() => {
    if (spokenUrl) return () => URL.revokeObjectURL(spokenUrl);
  }, [spokenUrl]);

  const toggleCardAudio = () => {
    spokenPlayer.stop();
    toggleAudio();
  };

  const toggleSpoken = () => {
    if (!spokenUrl) return;
    stopAudio();
    if (spokenPlayer.playingUrl) spokenPlayer.stop();
    else spokenPlayer.play(spokenUrl);
  };

  const revealActions =
    !isPolishToEnglish && settings.speakFirst ? (
      <SpeakFirstActions
        onStart={stopAudio}
        onSpoken={(recording) => {
          setSpokenUrl(URL.createObjectURL(recording));
          setRevealed(true);
        }}
        onReveal={() => setRevealed(true)}
      />
    ) : undefined;

  const tappableTextOptions = useMemo(
    () => ({
      translations: sentence.translations,
      sentenceId: sentence.id,
      onUpdateTranslation,
      sentenceContext: sentence.polish,
    }),
    [sentence.translations, sentence.id, sentence.polish, onUpdateTranslation]
  );

  const questionContent =
    isPolishToEnglish && hidePolish && !revealed ? (
      <HiddenPolishPlaceholder />
    ) : isPolishToEnglish ? (
      renderTappableText(sentence.polish, tappableTextOptions)
    ) : (
      sentence.english
    );

  const answerContent = isPolishToEnglish
    ? sentence.english
    : renderTappableText(sentence.polish, tappableTextOptions);

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: 'Delete Sentence',
      message: 'Are you sure you want to delete this sentence?',
      confirmLabel: 'Delete',
    });
    if (confirmed) onDelete?.();
  };

  const header = <LevelChip $level={sentence.level} label={sentence.level} />;

  const headerActions = (
    <>
      {hasAudio && <AudioButton isPlaying={isPlaying} onToggle={toggleCardAudio} />}
      {hasAudio && isPolishToEnglish && <HidePolishButton />}
      {!isPolishToEnglish && <SpeakFirstToggle />}
    </>
  );

  const tags = sentence.tags.length > 0 && (
    <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 1, rowGap: 0.5, mb: 2 }}>
      {sentence.tags.map((tag) => (
        <TagChip key={tag} label={tag} size="small" />
      ))}
    </Stack>
  );

  const question = (
    <>
      {!isPolishToEnglish && tags}
      <SentenceText sx={{ mb: 2 }}>{questionContent}</SentenceText>
    </>
  );

  const answer = (
    <>
      {isPolishToEnglish && tags}
      <AnswerTextBox sx={{ mb: 2 }}>{answerContent}</AnswerTextBox>
      {spokenUrl && (
        <CompareButtons
          spoken={{ isPlaying: !!spokenPlayer.playingUrl, onToggle: toggleSpoken }}
          card={hasAudio ? { isPlaying, onToggle: toggleCardAudio } : undefined}
        />
      )}
    </>
  );

  return (
    <>
      <FlashcardShell
        {...shellProps}
        revealed={revealed}
        isViewingHistory={isViewingHistory}
        maxWidth={520}
        canEdit={canEdit}
        onReveal={() => setRevealed(true)}
        revealActions={revealActions}
        onDelete={handleDelete}
        header={header}
        headerActions={headerActions}
        question={question}
        answer={answer}
      />
      {confirmDialog}
    </>
  );
}
