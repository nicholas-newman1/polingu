import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';

interface DeleteAccountDialogProps {
  /** The learner's email or uid, which the admin retypes to confirm. */
  account: string;
  open: boolean;
  onClose: () => void;
  /** Deletes the account; returns an error message to show, or null when it worked. */
  onDelete: () => Promise<string | null>;
}

/** Admin confirmation for deleting a learner's account on their request. */
export function DeleteAccountDialog({
  account,
  open,
  onClose,
  onDelete,
}: DeleteAccountDialogProps) {
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (deleting) return;
    setTyped('');
    setError(null);
    onClose();
  };

  const confirm = async () => {
    setDeleting(true);
    setError(null);
    const failure = await onDelete();
    setDeleting(false);
    if (failure) setError(failure);
    else close();
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle>Delete this account?</DialogTitle>
      <DialogContent>
        <Typography sx={{ mb: 2 }}>
          This permanently deletes <strong>{account}</strong> and everything in it: review progress,
          their own cards, settings, and the books and audio in their library. It can&apos;t be
          undone.
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Download their data first if they asked for a copy. Backup copies are erased within 4
          weeks.
        </Typography>
        <TextField
          label="Type the account again to confirm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          disabled={deleting}
          fullWidth
          autoComplete="off"
          slotProps={{ htmlInput: { 'data-qa': 'delete-account-confirm-input' } }}
        />
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={deleting}>
          Cancel
        </Button>
        <Button
          onClick={confirm}
          color="error"
          variant="contained"
          disabled={deleting || typed.trim() !== account}
          data-qa="delete-account-confirm"
        >
          {deleting ? 'Deleting…' : 'Delete account'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
