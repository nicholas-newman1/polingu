import { useState, type FormEvent } from 'react';
import { Box, Button, CircularProgress, DialogTitle, TextField } from '@mui/material';
import { KeyboardAwareModalDialog } from '../../components/KeyboardAwareModalDialog';
import { NeedsConnection } from '../../components/NeedsConnection';
import { ModalActions, ModalContent, ModalHeader } from '../../components/modalStyles';
import { useConversation } from '../../contexts/ConversationContext';
import { MAX_PHRASE_LENGTH, toConversationError } from '../../lib/conversation';

interface PhraseDialogProps {
  open: boolean;
  onClose: () => void;
}

/** "How do I say…?": takes English, and leaves the Polish in the conversation to say aloud. */
export function PhraseDialog({ open, onClose }: PhraseDialogProps) {
  const { askPhrase, cancelPhrase } = useConversation();
  const [english, setEnglish] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    cancelPhrase();
    setLoading(false);
    setError(null);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const wanted = english.trim();
    if (!wanted || loading) return;
    setLoading(true);
    setError(null);
    try {
      if (!(await askPhrase(wanted))) return;
      setEnglish('');
      onClose();
    } catch (failure) {
      setError(toConversationError(failure).message);
    }
    setLoading(false);
  };

  return (
    <KeyboardAwareModalDialog open={open} onClose={close} aria-labelledby="phrase-dialog-title">
      <Box component="form" onSubmit={submit}>
        <ModalHeader>
          <DialogTitle id="phrase-dialog-title" sx={{ p: 0, fontWeight: 500 }}>
            How do I say…?
          </DialogTitle>
        </ModalHeader>
        <ModalContent>
          <TextField
            autoFocus
            fullWidth
            multiline
            maxRows={4}
            label="What you want to say, in English"
            placeholder="Could I pay by card?"
            value={english}
            onChange={(event) => setEnglish(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) void submit(event);
            }}
            error={!!error}
            helperText={error}
            slotProps={{ htmlInput: { maxLength: MAX_PHRASE_LENGTH } }}
          />
        </ModalContent>
        <ModalActions>
          <Button color="inherit" onClick={close}>
            Cancel
          </Button>
          <NeedsConnection>
            <Button
              type="submit"
              variant="contained"
              disabled={loading || !english.trim()}
              startIcon={loading && <CircularProgress size={16} color="inherit" />}
            >
              Show me
            </Button>
          </NeedsConnection>
        </ModalActions>
      </Box>
    </KeyboardAwareModalDialog>
  );
}
