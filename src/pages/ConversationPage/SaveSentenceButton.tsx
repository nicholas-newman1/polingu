import { useState } from 'react';
import { Box, Button } from '@mui/material';
import BookmarkAdd from '@mui/icons-material/BookmarkAddOutlined';
import Check from '@mui/icons-material/Check';
import { useAddSentence } from '../../contexts/AddSentenceContext';
import { useSentences } from '../../hooks/useReviewData';
import { useCustomItemWrites } from '../../hooks/useCustomItemWrites';
import { useSaveError } from '../../hooks/useSaveError';
import { customSentenceStorage } from '../../lib/storage/customSentences';
import { findCustomSentenceWithSamePolish } from '../../lib/utils/findDuplicateCustomSentence';
import { createCustomItem } from '../../types/customItems';
import type { ConversationLevel } from '../../types/conversation';

interface SaveSentenceButtonProps {
  polish: string;
  english: string;
  level: ConversationLevel;
}

/** Adds a line to the learner's own sentences, as it is or edited first, to review later. */
export function SaveSentenceButton({ polish, english, level }: SaveSentenceButtonProps) {
  const { customSentences, setCustomSentences } = useSentences();
  const { add } = useCustomItemWrites(customSentenceStorage, setCustomSentences);
  const showSaveError = useSaveError();
  const addSentence = useAddSentence();
  // Differs from `polish` once the learner has saved an edited version.
  const [savedPolish, setSavedPolish] = useState(polish);
  const isSaved = !!findCustomSentenceWithSamePolish(customSentences, savedPolish);

  const save = () => {
    if (isSaved) return;
    setSavedPolish(polish);
    add(createCustomItem({ polish, english, level, tags: [] })).catch(showSaveError);
  };

  return (
    // Puts the icon under the start of the text above.
    <Box sx={{ display: 'flex', flexWrap: 'wrap', ml: -0.75 }}>
      {/* Not `disabled` once saved, as that would take keyboard focus away. */}
      <Button
        size="small"
        color={isSaved ? 'success' : 'primary'}
        startIcon={isSaved ? <Check /> : <BookmarkAdd />}
        aria-disabled={isSaved}
        onClick={save}
        sx={{ px: 1 }}
      >
        {isSaved ? 'In your sentences' : 'Save to my sentences'}
      </Button>
      {!isSaved && (
        <Button
          size="small"
          color="inherit"
          onClick={() => addSentence?.openAddSentence({ polish, english, level }, setSavedPolish)}
          sx={{ px: 1, color: 'text.secondary' }}
        >
          Edit first
        </Button>
      )}
    </Box>
  );
}
