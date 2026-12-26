import { useId, useMemo, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  Collapse,
  IconButton,
  InputLabel,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TablePagination,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PlaylistRemoveIcon from '@mui/icons-material/PlaylistRemove';
import { styled } from '../../lib/styled';
import { useSnackbar } from '../../contexts/SnackbarContext';
import { useExampleWrites } from '../../hooks/useExampleWrites';
import { useReviewDataLoading, useVocabulary } from '../../hooks/useReviewData';
import { useSaveError } from '../../hooks/useSaveError';
import { PageLoading } from '../../components/PageLoading';
import { MetaChip, PrimaryCell } from '../../components/CustomItemPage';
import {
  FilterSelect,
  FiltersRow,
  SearchField,
  StyledTableContainer,
} from '../../components/CustomItemPage/styles';
import { usePagination } from '../../components/CustomItemPage/usePagination';
import { renderSelectOptions } from '../../components/selectOptions';
import { hasExampleSentence } from '../../lib/storage/vocabularyExamples';
import capitalize from '../../lib/utils/capitalize';
import { foldForSearch, matchesSearch } from '../../lib/utils/foldForSearch';
import { PARTS_OF_SPEECH, type ExampleSentence, type VocabularyWord } from '../../types/vocabulary';
import { WordDraftCard } from './WordDraftCard';

const BATCH_SIZE = 10;

const BUILT_IN = 'built-in';
const MINE = 'my words';
/** Most words the learner adds have no part of speech. */
const NO_TYPE = 'not set';

const sourceOf = (word: VocabularyWord) => (word.isCustom ? MINE : BUILT_IN);
const typeOf = (word: VocabularyWord) => word.partOfSpeech ?? NO_TYPE;
/** Built-in ids are numbers and custom ids start with "custom_", so they never clash. */
const keyOf = (word: VocabularyWord) => String(word.id);

const PageContainer = styled(Box)({
  maxWidth: 900,
  margin: '0 auto',
  width: '100%',
});

interface FilterProps {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
}

function Filter({ label, options, value, onChange }: FilterProps) {
  return (
    <FilterSelect size="small">
      <InputLabel>{label}</InputLabel>
      <Select value={value} onChange={(e) => onChange(e.target.value)} label={label}>
        {renderSelectOptions(options, 'All', capitalize)}
      </Select>
    </FilterSelect>
  );
}

interface WordTableProps {
  /** Names the table for screen readers. */
  label: string;
  words: VocabularyWord[];
  /** Changes with the filters, to go back to the first page. */
  resetKey: string;
  emptyMessage: string;
  renderActions: (word: VocabularyWord) => ReactNode;
}

function WordTable({ label, words, resetKey, emptyMessage, renderActions }: WordTableProps) {
  const { paginatedItems, ...pagination } = usePagination(words, resetKey);

  return (
    <>
      <StyledTableContainer elevation={0}>
        <Table size="small" aria-label={label}>
          <TableHead>
            <TableRow>
              <TableCell>Polish</TableCell>
              <TableCell>English</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Source</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {paginatedItems.map((word) => (
              <TableRow key={keyOf(word)}>
                <TableCell>
                  <PrimaryCell>{word.polish}</PrimaryCell>
                </TableCell>
                <TableCell>{word.english}</TableCell>
                <TableCell>
                  {word.partOfSpeech && <MetaChip label={word.partOfSpeech} size="small" />}
                </TableCell>
                <TableCell>{capitalize(sourceOf(word))}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {renderActions(word)}
                </TableCell>
              </TableRow>
            ))}
            {words.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} align="center" sx={{ py: 4 }}>
                  <Typography color="text.secondary">{emptyMessage}</Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </StyledTableContainer>
      <TablePagination
        component="div"
        count={pagination.count}
        page={pagination.page}
        rowsPerPage={pagination.rowsPerPage}
        rowsPerPageOptions={[10, 25, 50]}
        onPageChange={(_, page) => pagination.onPageChange(page)}
        onRowsPerPageChange={(e) => pagination.onRowsPerPageChange(Number(e.target.value))}
      />
    </>
  );
}

/** The words left without sentences for good, folded away until asked for. */
function SkippedSection({ count, children }: { count: number; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  return (
    <Box sx={{ mt: 2 }}>
      <Button
        color="inherit"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={contentId}
        endIcon={expanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
      >
        Permanently skipped ({count})
      </Button>
      <Collapse in={expanded} id={contentId} unmountOnExit>
        <Box sx={{ pt: 1 }}>{children}</Box>
      </Collapse>
    </Box>
  );
}

/** Admin page: drafts example sentences for the vocabulary cards that have none. */
export function MissingSentencesPage() {
  const loading = useReviewDataLoading();
  const { systemWords, customWords } = useVocabulary();
  const exampleWrites = useExampleWrites();
  const { showSnackbar } = useSnackbar();
  const showSaveError = useSaveError();

  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [type, setType] = useState('');
  /** The words being drafted, as they were when added, so a background sync doesn't redraft them. */
  const [batch, setBatch] = useState<VocabularyWord[]>([]);
  /** The word last picked from the table, whose card appears above it. */
  const [picked, setPicked] = useState<string | null>(null);
  // What was saved on this visit, which holds even if a sync that started before the save
  // brings the old word back.
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  /** Words skipped permanently (true) or restored (false). */
  const [skipChanges, setSkipChanges] = useState<ReadonlyMap<string, boolean>>(new Map());
  /** Words skipped for now: left out of the next batches until the page is opened again. */
  const [postponed, setPostponed] = useState<ReadonlySet<string>>(new Set());

  const [missing, skipped] = useMemo(() => {
    const isSkipped = (word: VocabularyWord) =>
      skipChanges.get(keyOf(word)) ?? word.examplesSkipped === true;
    const words = [...systemWords, ...customWords].filter(
      (word) => !hasExampleSentence(word) && !saved.has(keyOf(word))
    );
    return [words.filter((word) => !isSkipped(word)), words.filter(isSkipped)];
  }, [systemWords, customWords, saved, skipChanges]);

  if (loading) return <PageLoading />;

  const inBatch = new Set(batch.map(keyOf));
  const query = foldForSearch(search);
  const matchesFilters = (word: VocabularyWord) =>
    (!source || sourceOf(word) === source) &&
    (!type || typeOf(word) === type) &&
    matchesSearch(query, word.polish, word.english);
  const waiting = missing.filter((word) => !inBatch.has(keyOf(word)) && matchesFilters(word));
  const nextWords = waiting.filter((word) => !postponed.has(keyOf(word))).slice(0, BATCH_SIZE);
  const filtered = Boolean(query || source || type);
  const filterKey = JSON.stringify([search, source, type]);
  const allDone = missing.length === 0 && batch.length === 0;
  const builtInCount = missing.filter((word) => !word.isCustom).length;

  const removeFromBatch = (word: VocabularyWord) =>
    setBatch((current) => current.filter((other) => keyOf(other) !== keyOf(word)));

  const handlePostpone = (word: VocabularyWord) => {
    setPostponed((current) => new Set(current).add(keyOf(word)));
    removeFromBatch(word);
  };

  /** Skips a word permanently, or restores it. Shown at once, and undone if it isn't saved. */
  const setSkipped = async (word: VocabularyWord, skip: boolean) => {
    const show = (value: boolean) =>
      setSkipChanges((current) => new Map(current).set(keyOf(word), value));
    show(skip);
    try {
      await exampleWrites.setSkipped(word, skip);
    } catch (e) {
      show(!skip);
      showSaveError(e);
      return;
    }
    if (skip) {
      showSnackbar(`Skipped "${word.polish}" permanently`, 'success', {
        action: { label: 'Undo', onClick: () => void setSkipped(word, false) },
      });
    } else {
      showSnackbar(`"${word.polish}" is back on the list`, 'success');
    }
  };

  const handleSkip = (word: VocabularyWord) => {
    removeFromBatch(word);
    void setSkipped(word, true);
  };

  const handleSave = async (word: VocabularyWord, sentences: ExampleSentence[]) => {
    try {
      await exampleWrites.add(word, sentences);
    } catch (e) {
      showSaveError(e);
      return;
    }
    setSaved((current) => new Set(current).add(keyOf(word)));
    removeFromBatch(word);
    showSnackbar(`Sentences saved for "${word.polish}"`, 'success');
  };

  return (
    <PageContainer>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {allDone
          ? `Every vocabulary card has an example sentence${skipped.length > 0 ? ' or is skipped' : ''}.`
          : `${builtInCount} built-in and ${missing.length - builtInCount} of your own words still need example sentences. Saved sentences also become sentence cards; those of built-in words are added for every learner.`}
      </Typography>

      {!(allDone && skipped.length === 0) && (
        <FiltersRow>
          <SearchField
            size="small"
            placeholder="Search words..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Filter label="Source" options={[BUILT_IN, MINE]} value={source} onChange={setSource} />
          <Filter
            label="Part of Speech"
            options={[...PARTS_OF_SPEECH, NO_TYPE]}
            value={type}
            onChange={setType}
          />
        </FiltersRow>
      )}

      {!allDone && (
        <>
          <Button
            variant="contained"
            startIcon={<AutoAwesomeIcon />}
            onClick={() => setBatch((current) => [...current, ...nextWords])}
            disabled={nextWords.length === 0}
            sx={{ mb: 2 }}
          >
            {nextWords.length > 0 ? `Draft next ${nextWords.length}` : 'Draft next'}
          </Button>

          <Stack spacing={2} sx={{ mb: batch.length > 0 ? 4 : 0 }}>
            {batch.map((word) => (
              <WordDraftCard
                key={keyOf(word)}
                word={word}
                scrollTo={picked === keyOf(word)}
                onSave={handleSave}
                onPostpone={handlePostpone}
                onSkip={handleSkip}
              />
            ))}
          </Stack>

          <WordTable
            label="Words without sentences"
            words={waiting}
            resetKey={filterKey}
            emptyMessage={filtered ? 'No words match your filters' : 'No more words to draft'}
            renderActions={(word) => (
              <>
                <Button
                  size="small"
                  onClick={() => {
                    setBatch((current) => [...current, word]);
                    setPicked(keyOf(word));
                  }}
                  aria-label={`draft sentences for ${word.polish}`}
                >
                  {postponed.has(keyOf(word)) ? 'Skipped – draft' : 'Draft'}
                </Button>
                <Tooltip title="Skip permanently">
                  <IconButton
                    size="small"
                    onClick={() => handleSkip(word)}
                    aria-label={`skip ${word.polish} permanently`}
                  >
                    <PlaylistRemoveIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </>
            )}
          />
        </>
      )}

      {skipped.length > 0 && (
        <SkippedSection count={skipped.length}>
          <WordTable
            label="Permanently skipped words"
            words={skipped.filter(matchesFilters)}
            resetKey={filterKey}
            emptyMessage="No words match your filters"
            renderActions={(word) => (
              <Button
                size="small"
                onClick={() => void setSkipped(word, false)}
                aria-label={`restore ${word.polish}`}
              >
                Restore
              </Button>
            )}
          />
        </SkippedSection>
      )}
    </PageContainer>
  );
}
