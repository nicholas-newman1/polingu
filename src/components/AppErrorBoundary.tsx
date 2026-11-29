import type { ReactNode } from 'react';
import * as Sentry from '@sentry/react';
import { Box, Button, Typography } from '@mui/material';
import { SITE_NAME } from '../constants';

function ErrorScreen() {
  return (
    <Box
      role="alert"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        p: 3,
        textAlign: 'center',
      }}
    >
      <Typography variant="h5" component="h1">
        Something went wrong
      </Typography>
      <Typography color="text.secondary">
        {SITE_NAME} hit an error. Reloading the page usually fixes it.
      </Typography>
      <Button variant="contained" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </Box>
  );
}

/** Shows a reload screen instead of a blank page when rendering fails, and reports the error. */
export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return <Sentry.ErrorBoundary fallback={<ErrorScreen />}>{children}</Sentry.ErrorBoundary>;
}
