import { useState, useRef } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { uploadBook, uploadText } from '../../../lib/reader';
import type { UploadProgress } from '../../../lib/media/storageFiles';
import { NeedsConnection } from '../../../components/NeedsConnection';
import { BookTitleAuthorFields } from './BookTitleAuthorFields';

interface AddBookDialogProps {
  open: boolean;
  onClose: () => void;
  onUploadProgress: (progress: UploadProgress | null) => void;
  onComplete: () => void;
  onError: (message: string) => void;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Upload failed. Please try again.';
}

export function AddBookDialog({
  open,
  onClose,
  onUploadProgress,
  onComplete,
  onError,
}: AddBookDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setTitle('');
    setAuthor('');
    setContent('');
  };

  const handleClose = () => {
    if (submitting) return;
    resetForm();
    onClose();
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const capturedTitle = title.trim() || undefined;
    const capturedAuthor = author.trim() || undefined;

    event.target.value = '';
    setSubmitting(true);
    onClose();
    resetForm();

    try {
      await uploadBook(file, onUploadProgress, {
        title: capturedTitle,
        author: capturedAuthor,
      });
      onComplete();
    } catch (error) {
      console.error('Upload failed:', error);
      onError(toErrorMessage(error));
    } finally {
      setSubmitting(false);
      onUploadProgress(null);
    }
  };

  const handlePasteText = async () => {
    if (!content.trim()) return;

    setSubmitting(true);
    try {
      await uploadText(
        {
          content,
          title: title.trim() || undefined,
          author: author.trim() || undefined,
        },
        onUploadProgress
      );
      onComplete();
      resetForm();
      onClose();
    } catch (error) {
      console.error('Upload failed:', error);
      onError(toErrorMessage(error));
    } finally {
      setSubmitting(false);
      onUploadProgress(null);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
        <DialogTitle>Add Book</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            <BookTitleAuthorFields
              title={title}
              author={author}
              onTitleChange={setTitle}
              onAuthorChange={setAuthor}
              titlePlaceholder="Optional — first line used if blank"
            />
            <TextField
              fullWidth
              label="Text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              multiline
              minRows={8}
              maxRows={16}
              placeholder="Paste your Polish text here..."
              required
            />
            <NeedsConnection>
              <Button
                fullWidth
                variant="outlined"
                startIcon={<UploadFileIcon />}
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting}
              >
                Upload PDF instead
              </Button>
            </NeedsConnection>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <NeedsConnection>
            <Button onClick={handlePasteText} disabled={submitting || !content.trim()}>
              {submitting ? 'Adding...' : 'Add Text'}
            </Button>
          </NeedsConnection>
        </DialogActions>
      </Dialog>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: 'none' }}
        onChange={handleFileSelect}
      />
    </>
  );
}
