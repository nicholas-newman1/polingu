import { Box, CircularProgress } from '@mui/material';

/** Shown in the content area while the page can't be shown yet. */
export function PageLoading() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
      <CircularProgress sx={{ color: 'text.disabled' }} />
    </Box>
  );
}
