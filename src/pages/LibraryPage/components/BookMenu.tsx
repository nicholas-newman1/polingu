import { Menu, MenuItem, ListItemIcon, ListItemText } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { useIsOnline } from '../../../hooks/useIsOnline';
import type { Book } from '../../../types/reader';

interface BookMenuProps {
  anchorEl: HTMLElement | null;
  book: Book | null;
  onClose: () => void;
  onEdit: (book: Book) => void;
  onDelete: (book: Book) => void;
}

export function BookMenu({ anchorEl, book, onClose, onEdit, onDelete }: BookMenuProps) {
  const isOnline = useIsOnline();
  const reason = isOnline ? undefined : 'Needs a connection';
  return (
    <Menu anchorEl={anchorEl} open={!!anchorEl && !!book} onClose={onClose}>
      <MenuItem
        disabled={!isOnline}
        onClick={() => {
          if (book) onEdit(book);
        }}
      >
        <ListItemIcon>
          <EditIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText primary="Edit" secondary={reason} />
      </MenuItem>
      <MenuItem
        disabled={!isOnline}
        onClick={() => {
          if (book) onDelete(book);
        }}
      >
        <ListItemIcon>
          <DeleteIcon fontSize="small" color="error" />
        </ListItemIcon>
        <ListItemText primary="Delete" secondary={reason} sx={{ color: 'error.main' }} />
      </MenuItem>
    </Menu>
  );
}
