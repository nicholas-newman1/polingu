import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RefreshIcon from '@mui/icons-material/Refresh';
import { styled } from '../../lib/styled';
import { ExampleRowsEditor } from '../../components/ExampleRowsEditor';
import { GeneratedExampleOptions } from '../../components/GeneratedExampleOptions';
import { useExampleRows, type ExampleRowsFormValues } from '../../hooks/useExampleRows';
import { useGeneratedExamples } from '../../hooks/useGeneratedExamples';
import { toExampleSentences } from '../../lib/generateExample';
import { polishForms } from '../../lib/utils/aspectPairs';
import type { ExampleSentence, VocabularyWord } from '../../types/vocabulary';

/** For each form the card holds, so a verb card gets up to two for each aspect. */
const SENTENCES_PER_FORM = 2;

const Card = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1.5),
  padding: theme.spacing(2),
  borderRadius: theme.shape.borderRadius,
  border: `1px solid ${theme.palette.divider}`,
  backgroundColor: theme.palette.background.paper,
}));

const Actions = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: theme.spacing(1),
}));

interface WordDraftCardProps {
  /** Must keep its identity while the card is shown: a new object drafts new sentences. */
  word: VocabularyWord;
  /** Scrolls to the card when it appears, for a word picked further down the page. */
  scrollTo: boolean;
  /** Stores the sentences. The page removes the card once they are saved. */
  onSave: (word: VocabularyWord, sentences: ExampleSentence[]) => Promise<void>;
  /** Puts the word off until the page is opened again. */
  onPostpone: (word: VocabularyWord) => void;
  /** Leaves the word without sentences for good. */
  onSkip: (word: VocabularyWord) => void;
}

/** Drafts example sentences for one word as soon as it is shown, to pick from, edit and save. */
export function WordDraftCard({ word, scrollTo, onSave, onPostpone, onSkip }: WordDraftCardProps) {
  const drafts = useGeneratedExamples({
    errorMessage: 'Failed to draft sentences. Please try again.',
    limit: polishForms(word.polish).length * SENTENCES_PER_FORM,
  });
  const { generate } = drafts;
  const form = useForm<ExampleRowsFormValues>({ defaultValues: { examples: [] } });
  const rows = useExampleRows(form);
  const written = useWatch({ control: form.control, name: 'examples' });
  const [saving, setSaving] = useState(false);

  const draftSentences = useCallback(() => {
    void generate({
      polish: word.polish,
      english: word.english,
      partOfSpeech: word.partOfSpeech,
      gender: word.gender,
    });
  }, [word, generate]);

  useEffect(draftSentences, [draftSentences]);

  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollTo) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [scrollTo]);

  const editDraft = (index: number) => {
    rows.append(toExampleSentences([drafts.items[index]]));
    drafts.remove(index);
  };

  const filled = written.map(({ id, polish, english }) => ({
    id,
    polish: polish.trim(),
    english: english.trim(),
  }));
  const complete = filled.filter((ex) => ex.polish && ex.english);
  // Saving removes the card, so it waits for a sentence that is half written or whose
  // translation is still to follow a change.
  const unfinished =
    rows.translation.isPending || filled.some((ex) => Boolean(ex.polish) !== Boolean(ex.english));
  const count = drafts.selected.size + complete.length;

  const save = async () => {
    setSaving(true);
    try {
      await onSave(word, [...toExampleSentences(drafts.selectedItems), ...complete]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card ref={cardRef} role="group" aria-label={word.polish}>
      <Typography fontWeight={500}>
        {word.polish}{' '}
        <Typography component="span" color="text.secondary">
          — {word.english}
        </Typography>
      </Typography>

      {drafts.isGenerating && (
        <Stack spacing={1} aria-label="drafting sentences">
          <Skeleton variant="rounded" height={64} />
          <Skeleton variant="rounded" height={64} />
        </Stack>
      )}
      {drafts.error && (
        <Typography variant="body2" color="error">
          {drafts.error}
        </Typography>
      )}
      {drafts.items.length > 0 && (
        <GeneratedExampleOptions
          examples={drafts.items}
          selected={drafts.selected}
          onToggle={drafts.toggle}
          onEdit={editDraft}
        />
      )}
      <ExampleRowsEditor rows={rows} dataQaPrefix="missing-sentences-example" />

      <Actions>
        <Button
          size="small"
          variant="contained"
          onClick={() => void save()}
          disabled={saving || drafts.isGenerating || unfinished || count === 0}
        >
          Save ({count})
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={draftSentences}
          disabled={saving || drafts.isGenerating}
        >
          {drafts.error ? 'Try again' : 'Regenerate'}
        </Button>
        <Button
          size="small"
          color="inherit"
          startIcon={<AddIcon />}
          onClick={rows.addEmptyRow}
          disabled={saving}
        >
          Write my own
        </Button>
        <Button size="small" color="inherit" onClick={() => onPostpone(word)} disabled={saving}>
          Skip for now
        </Button>
        <Button size="small" color="inherit" onClick={() => onSkip(word)} disabled={saving}>
          Skip permanently
        </Button>
      </Actions>
    </Card>
  );
}
