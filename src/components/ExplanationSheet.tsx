import { useId, type MouseEvent, type ReactNode } from 'react';
import {
  Box,
  Button,
  Chip,
  Drawer,
  IconButton,
  Skeleton,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import { styled } from '../lib/styled';
import { ModalDialog, ModalHeader } from './modalStyles';
import { useBackClose } from '../hooks/useBackClose';
import { useReprioritizeVocabularyWord } from '../hooks/useReprioritizeVocabularyWord';
import { useAddToVocabulary } from '../contexts/AddToVocabularyContext';
import type {
  Explanation,
  LexemeExplanation,
  PhraseExpression,
  PhraseWord,
} from '../lib/explainTranslation';
import type { NounGender, PartOfSpeech } from '../types/vocabulary';

export type ExplanationState =
  | { status: 'loading' }
  | { status: 'done'; explanation: Explanation }
  | { status: 'error'; message: string; canRetry: boolean };

interface ExplanationSheetProps {
  open: boolean;
  target: { text: string; translation?: string | null };
  state: ExplanationState;
  onClose: () => void;
  onRetry: () => void;
}

const Body = styled(Box)(({ theme }) => ({
  padding: theme.spacing(2.5, 3, 3),
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(2),
  overflowY: 'auto',
}));

const Section = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(0.75),
}));

const SectionLabel = styled(Typography)(({ theme }) => ({
  fontSize: '0.7rem',
  fontWeight: 600,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  color: theme.palette.text.secondary,
}));

const FactGrid = styled('dl')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  columnGap: theme.spacing(2),
  rowGap: theme.spacing(0.5),
  margin: 0,
  '& dt': { color: theme.palette.text.secondary, fontSize: '0.875rem' },
  '& dd': { margin: 0, fontSize: '0.875rem' },
}));

const Row = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'flex-start',
  gap: theme.spacing(1),
  padding: theme.spacing(1, 0),
  '& + &': { borderTop: `1px solid ${theme.palette.divider}` },
}));

const Muted = ({ children }: { children: ReactNode }) => (
  <Typography variant="body2" color="text.secondary">
    {children}
  </Typography>
);

function grammarLabel(partOfSpeech: PartOfSpeech | null, gender: NounGender | null) {
  return [partOfSpeech, gender].filter(Boolean).join(' · ');
}

// --- Adding the base form to vocabulary -------------------------------------------------

interface BaseForm {
  polish: string;
  english: string;
  partOfSpeech: PartOfSpeech | null;
  gender?: NounGender | null;
}

const vocabDetails = ({ partOfSpeech, gender }: BaseForm) => ({
  ...(partOfSpeech && { partOfSpeech }),
  ...(gender && { gender }),
});

/** What the learner's vocabulary has for `form`, and what they can do about it. */
function useDeckEntry(form: BaseForm) {
  const addToVocabulary = useAddToVocabulary();
  const { findInDeck, canReprioritize, reprioritize, studyNext } = useReprioritizeVocabularyWord();
  const word = findInDeck(form.polish);
  return {
    word,
    add: addToVocabulary
      ? (event: MouseEvent<HTMLElement>) => {
          // The add form hides this sheet from assistive technology, so focus must leave it.
          event.currentTarget.blur();
          addToVocabulary.openAddToVocabulary(form.polish, form.english, vocabDetails(form));
        }
      : undefined,
    reviewAgain: word && canReprioritize(word.id) ? () => reprioritize(word.id) : undefined,
    studyNext: word && !canReprioritize(word.id) ? () => studyNext(word.id) : undefined,
  };
}

/** The base form's place in the deck: an add button, or what the deck already has. */
function DeckAction({ form }: { form: BaseForm }) {
  const { word, add, reviewAgain, studyNext } = useDeckEntry(form);

  if (!word) {
    return add ? (
      <Button variant="contained" startIcon={<AddIcon />} onClick={add} sx={{ alignSelf: 'start' }}>
        Add “{form.polish}” to vocabulary
      </Button>
    ) : null;
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <CheckCircleIcon color="success" fontSize="small" />
      <Typography variant="body2">
        In your vocabulary: <strong>{word.polish}</strong> – {word.english}
      </Typography>
      {reviewAgain && (
        <Button size="small" onClick={reviewAgain}>
          Review again
        </Button>
      )}
      {studyNext && (
        <Button size="small" onClick={studyNext}>
          Study next
        </Button>
      )}
    </Box>
  );
}

/** A compact version for one word of a phrase. */
function DeckIcon({ form }: { form: BaseForm }) {
  const { word, add } = useDeckEntry(form);
  if (word) {
    return (
      <CheckCircleIcon
        color="success"
        fontSize="small"
        titleAccess={`“${word.polish}” is in your vocabulary`}
        sx={{ m: 0.5 }}
      />
    );
  }
  if (!add) return null;
  return (
    <IconButton size="small" onClick={add} aria-label={`Add “${form.polish}” to vocabulary`}>
      <AddIcon fontSize="small" />
    </IconButton>
  );
}

// --- The explanation itself -------------------------------------------------------------

function LexemeView({ lexeme, selected }: { lexeme: LexemeExplanation; selected: string }) {
  const facts: Array<[string, string]> = [];
  if (lexeme.genitiveSingular) facts.push(['Genitive', lexeme.genitiveSingular]);
  if (lexeme.aspect) facts.push(['Aspect', lexeme.aspect]);
  if (lexeme.aspectPartner) facts.push(['Aspect pair', lexeme.aspectPartner]);
  if (lexeme.presentForms) facts.push(['Forms', lexeme.presentForms]);
  if (lexeme.derivedFrom) facts.push(['From', lexeme.derivedFrom]);
  const label = grammarLabel(lexeme.partOfSpeech, lexeme.gender);

  return (
    <>
      <Section>
        <SectionLabel>Base form</SectionLabel>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h5" component="p" fontWeight={600}>
            {lexeme.lemma}
          </Typography>
          {label && <Chip size="small" label={label} />}
        </Box>
        <Typography variant="body1">{lexeme.lemmaTranslation}</Typography>
        {lexeme.formNote && (
          <Muted>
            <em>{selected}</em>: {lexeme.formNote}
          </Muted>
        )}
      </Section>

      {facts.length > 0 && (
        <FactGrid>
          {facts.map(([term, value]) => (
            <Box key={term} sx={{ display: 'contents' }}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </Box>
          ))}
        </FactGrid>
      )}

      <Section>
        <SectionLabel>Here</SectionLabel>
        <Typography variant="body2">{lexeme.contextNuance}</Typography>
        {lexeme.alternativeReading && <Muted>Could also be: {lexeme.alternativeReading}</Muted>}
      </Section>

      {lexeme.synonyms.length > 0 && (
        <Section>
          <SectionLabel>Similar words</SectionLabel>
          {lexeme.synonyms.map((synonym) => (
            <Typography key={synonym.word} variant="body2">
              <strong>{synonym.word}</strong> – {synonym.nuance}
            </Typography>
          ))}
        </Section>
      )}

      <DeckAction
        form={{
          polish: lexeme.lemma,
          english: lexeme.lemmaTranslation,
          partOfSpeech: lexeme.partOfSpeech,
          gender: lexeme.gender,
        }}
      />
    </>
  );
}

function PhraseWordRow({ word }: { word: PhraseWord }) {
  return (
    <Row>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2">
          <strong>{word.text}</strong>
          {word.lemma.toLowerCase() !== word.text.toLowerCase() && <> → {word.lemma}</>} –{' '}
          {word.gloss}
        </Typography>
        {(word.partOfSpeech || word.formNote) && (
          <Typography variant="caption" color="text.secondary">
            {[word.partOfSpeech, word.formNote].filter(Boolean).join(' · ')}
          </Typography>
        )}
      </Box>
      <DeckIcon
        form={{ polish: word.lemma, english: word.gloss, partOfSpeech: word.partOfSpeech }}
      />
    </Row>
  );
}

function ExpressionRow({ expression }: { expression: PhraseExpression }) {
  return (
    <Row>
      <Typography variant="body2" sx={{ flex: 1 }}>
        <strong>{expression.lemma}</strong> – {expression.translation}
      </Typography>
      <DeckIcon
        form={{ polish: expression.lemma, english: expression.translation, partOfSpeech: null }}
      />
    </Row>
  );
}

function ExplanationView({
  explanation,
  selected,
}: {
  explanation: Explanation;
  selected: string;
}) {
  switch (explanation.kind) {
    case 'lexeme':
      return <LexemeView lexeme={explanation.lexeme} selected={selected} />;
    case 'phrase':
      return (
        <>
          <Section>
            <SectionLabel>Word by word</SectionLabel>
            <Box>
              {explanation.words.map((word, i) => (
                <PhraseWordRow key={`${i}-${word.text}`} word={word} />
              ))}
            </Box>
          </Section>
          {explanation.expressions.length > 0 && (
            <Section>
              <SectionLabel>Expressions</SectionLabel>
              <Box>
                {explanation.expressions.map((expression) => (
                  <ExpressionRow key={expression.lemma} expression={expression} />
                ))}
              </Box>
            </Section>
          )}
        </>
      );
    case 'none':
      return <Muted>{explanation.reason}</Muted>;
  }
}

function Loading() {
  return (
    <Box aria-busy="true" aria-label="Loading explanation" role="status">
      <Skeleton variant="text" width="40%" sx={{ fontSize: '2rem' }} />
      <Skeleton variant="text" width="60%" />
      <Skeleton variant="text" width="85%" />
      <Skeleton variant="text" width="75%" />
      <Skeleton variant="text" width="80%" />
    </Box>
  );
}

/**
 * The sheet "More about this word" opens: a bottom sheet on phones, a dialog on wider
 * screens.
 */
export function ExplanationSheet({ open, target, state, onClose, onRetry }: ExplanationSheetProps) {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  const titleId = useId();
  useBackClose(open, onClose);

  const content = (
    <>
      <ModalHeader sx={{ alignItems: 'flex-start', gap: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography id={titleId} variant="h6" component="h2" fontWeight={600}>
            {target.text}
          </Typography>
          {target.translation && <Muted>{target.translation}</Muted>}
        </Box>
        <IconButton onClick={onClose} size="small" aria-label="close">
          <CloseIcon />
        </IconButton>
      </ModalHeader>
      <Body>
        {state.status === 'loading' && <Loading />}
        {state.status === 'done' && (
          <ExplanationView explanation={state.explanation} selected={target.text} />
        )}
        {state.status === 'error' && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="body2" color="text.secondary" role="alert">
              {state.message}
            </Typography>
            {state.canRetry && (
              <Button size="small" onClick={onRetry}>
                Try again
              </Button>
            )}
          </Box>
        )}
      </Body>
    </>
  );

  const labelled = { role: 'dialog', 'aria-labelledby': titleId };

  if (isPhone) {
    return (
      <Drawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        PaperProps={{
          ...labelled,
          sx: {
            maxHeight: '85vh',
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            paddingBottom: 'env(safe-area-inset-bottom)',
          },
        }}
      >
        {content}
      </Drawer>
    );
  }

  return (
    <ModalDialog open={open} onClose={onClose} $maxWidth={440} aria-labelledby={titleId}>
      {content}
    </ModalDialog>
  );
}
