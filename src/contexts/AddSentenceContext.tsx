import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { EditSentenceModal, type NewSentenceValues } from '../components/EditSentenceModal';
import { customSentenceStorage } from '../lib/storage/customSentences';
import { findCustomSentenceWithSamePolish } from '../lib/utils/findDuplicateCustomSentence';
import type { Sentence } from '../types/sentences';
import { createCustomItem } from '../types/customItems';
import { useSentences } from '../hooks/useReviewData';
import { useReprioritizeSentence } from '../hooks/useReprioritizeSentence';
import { useCustomItemWrites } from '../hooks/useCustomItemWrites';

interface AddSentenceContextType {
  /** `onAdd` is told the Polish the sentence was added with. */
  openAddSentence: (initialValues?: NewSentenceValues, onAdd?: (polish: string) => void) => void;
}

export const AddSentenceContext = createContext<AddSentenceContextType | null>(null);

interface AddSentenceProviderProps {
  children: ReactNode;
}

export function AddSentenceProvider({ children }: AddSentenceProviderProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [request, setRequest] = useState<{
    initialValues?: NewSentenceValues;
    onAdd?: (polish: string) => void;
  }>({});
  const { customSentences, setCustomSentences } = useSentences();
  const { showDuplicateError } = useReprioritizeSentence();
  const { add } = useCustomItemWrites(customSentenceStorage, setCustomSentences);

  const openAddSentence = useCallback<AddSentenceContextType['openAddSentence']>(
    (initialValues, onAdd) => {
      setRequest({ initialValues, onAdd });
      setModalOpen(true);
    },
    []
  );

  // Translatable text reads this context, so a stable value keeps every word from re-rendering.
  const value = useMemo(() => ({ openAddSentence }), [openAddSentence]);

  const handleClose = () => {
    setModalOpen(false);
    setRequest({});
  };

  const handleSave = (sentenceData: Omit<Sentence, 'id'>) => {
    const duplicate = findCustomSentenceWithSamePolish(customSentences, sentenceData.polish);
    if (duplicate) {
      showDuplicateError(duplicate.id);
      return false;
    }
    request.onAdd?.(sentenceData.polish);
    return add(createCustomItem(sentenceData));
  };

  return (
    <AddSentenceContext.Provider value={value}>
      {children}
      <EditSentenceModal
        open={modalOpen}
        onClose={handleClose}
        onSave={handleSave}
        sentence={null}
        initialValues={request.initialValues}
      />
    </AddSentenceContext.Provider>
  );
}

export function useAddSentence() {
  const context = useContext(AddSentenceContext);
  return context;
}
