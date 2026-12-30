import { Button } from '@mui/material';
import BookmarkAdd from '@mui/icons-material/BookmarkAddOutlined';
import Check from '@mui/icons-material/Check';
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

/** Adds a line to the learner's own sentences, where it comes up in reviews. */
export function SaveSentenceButton({ polish, english, level }: SaveSentenceButtonProps) {
  const { customSentences, setCustomSentences } = useSentences();
  const { add } = useCustomItemWrites(customSentenceStorage, setCustomSentences);
  const showSaveError = useSaveError();
  const isSaved = !!findCustomSentenceWithSamePolish(customSentences, polish);

  const save = () => {
    if (isSaved) return;
    add(createCustomItem({ polish, english, level, tags: [] })).catch(showSaveError);
  };

  // Not `disabled` once saved, as that would take keyboard focus away.
  return (
    <Button
      size="small"
      color={isSaved ? 'success' : 'primary'}
      startIcon={isSaved ? <Check /> : <BookmarkAdd />}
      aria-disabled={isSaved}
      onClick={save}
      // Puts the icon under the start of the text above.
      sx={{ px: 1, ml: -0.75 }}
    >
      {isSaved ? 'In your sentences' : 'Save to my sentences'}
    </Button>
  );
}
