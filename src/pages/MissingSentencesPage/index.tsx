import { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Box,
  Button,
  CircularProgress,
  InputLabel,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { styled } from '../../lib/styled';
import { useAuthContext } from '../../contexts/AuthContext';
import { useSnackbar } from '../../contexts/SnackbarContext';
import { useCustomItemWrites } from '../../hooks/useCustomItemWrites';
import { useReviewDataLoading, useVocabulary } from '../../hooks/useReviewData';
import { useSaveError } from '../../hooks/useSaveError';
import { MetaChip, PrimaryCell } from '../../components/CustomItemPage';
import {
  FilterSelect,
  FiltersRow,
  SearchField,
  StyledTableContainer,
} from '../../components/CustomItemPage/styles';
import { usePagination } from '../../components/CustomItemPage/usePagination';
import { renderSelectOptions } from '../../components/selectOptions';
import { customVocabularyStorage } from '../../lib/storage/customVocabulary';
import { addVocabularyExamples, hasExampleSentence } from '../../lib/storage/vocabularyExamples';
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
  words: VocabularyWord[];
  skipped: ReadonlySet<string>;
  /** Changes with the filters, to go back to the first page. */
  resetKey: string;
  onDraft: (word: VocabularyWord) => void;
}

function WordTable({ words, skipped, resetKey, onDraft }: WordTableProps) {
  const { paginatedItems, ...pagination } = usePagination(words, resetKey);

  return (
    <>
      <StyledTableContainer elevation={0}>
        <Table size="small">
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
                <TableCell align="right">
                  <Button
                    size="small"
                    onClick={() => onDraft(word)}
                    aria-label={`draft sentences for ${word.polish}`}
                  >
                    {skipped.has(keyOf(word)) ? 'Skipped – draft' : 'Draft'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {words.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} align="center" sx={{ py: 4 }}>
                  <Typography color="text.secondary">No words match your filters</Typography>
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

/** Admin page: drafts example sentences for the vocabulary cards that have none. */
export function MissingSentencesPage() {
  const { isAdmin } = useAuthContext();
  const loading = useReviewDataLoading();
  const { systemWords, customWords, setSystemWords, setCustomWords } = useVocabulary();
  const customWrites = useCustomItemWrites(customVocabularyStorage, setCustomWords);
  const { showSnackbar } = useSnackbar();
  const showSaveError = useSaveError();

  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [type, setType] = useState('');
  /** The words being drafted, as they were when added, so a background sync doesn't redraft them. */
  const [batch, setBatch] = useState<VocabularyWord[]>([]);
  /** Kept out of the list even if a sync that started before the save brings the old word back. */
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());

  const missing = useMemo(
    () =>
      [...systemWords, ...customWords].filter(
        (word) => !hasExampleSentence(word) && !saved.has(keyOf(word))
      ),
    [systemWords, customWords, saved]
  );

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress sx={{ color: 'text.disabled' }} />
      </Box>
    );
  }

  const inBatch = new Set(batch.map(keyOf));
  const query = foldForSearch(search);
  const waiting = missing.filter(
    (word) =>
      !inBatch.has(keyOf(word)) &&
      (!source || sourceOf(word) === source) &&
      (!type || typeOf(word) === type) &&
      matchesSearch(query, word.polish, word.english)
  );
  const nextWords = waiting.filter((word) => !skipped.has(keyOf(word))).slice(0, BATCH_SIZE);
  const builtInCount = missing.filter((word) => !word.isCustom).length;

  const removeFromBatch = (word: VocabularyWord) =>
    setBatch((current) => current.filter((other) => keyOf(other) !== keyOf(word)));

  const handleSkip = (word: VocabularyWord) => {
    setSkipped((current) => new Set(current).add(keyOf(word)));
    removeFromBatch(word);
  };

  const handleSave = async (word: VocabularyWord, sentences: ExampleSentence[]) => {
    try {
      const examples = await addVocabularyExamples(word, sentences);
      if (word.isCustom) {
        // Already on the server; this brings the word's offline copy and the list up to date.
        await customWrites.update(keyOf(word), { examples });
      } else {
        setSystemWords((words) =>
          words.map((other) => (other.id === word.id ? { ...other, examples } : other))
        );
      }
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
        {missing.length === 0
          ? 'Every vocabulary card has an example sentence.'
          : `${builtInCount} built-in and ${missing.length - builtInCount} of your own words have no example sentences. Saved sentences also become sentence cards; those of built-in words are added for every learner.`}
      </Typography>

      {missing.length > 0 && (
        <>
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
                onSave={handleSave}
                onSkip={handleSkip}
              />
            ))}
          </Stack>

          <WordTable
            words={waiting}
            skipped={skipped}
            resetKey={JSON.stringify([search, source, type])}
            onDraft={(word) => setBatch((current) => [...current, word])}
          />
        </>
      )}
    </PageContainer>
  );
}
