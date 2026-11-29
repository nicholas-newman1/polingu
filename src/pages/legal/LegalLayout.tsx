import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, Typography } from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import { SITE_NAME } from '../../constants';

/** Who runs the app and how to reach them, shown on the privacy policy and terms. */
export const OPERATOR_NAME = 'Nicholas Newman';
export const CONTACT_EMAIL = 'nicholas.newman1@hotmail.com';

/** The date both documents last changed; update it with any change to either. */
const LEGAL_LAST_UPDATED = 'November 29, 2026';

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mt: 4 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Box
        sx={{ '& p': { mt: 0, mb: 1.5 }, '& ul': { mt: 0, mb: 1.5, pl: 3 }, '& li': { mb: 0.5 } }}
      >
        {children}
      </Box>
    </Box>
  );
}

/**
 * A plain reading page outside the app's layout, so it opens for anyone, signed in or not,
 * including people following a link from Google's sign-in screen.
 */
export function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  const navigate = useNavigate();
  // React Router counts in-app history entries; a page opened directly has none to go back to.
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;

  return (
    <Box sx={{ maxWidth: 720, mx: 'auto', px: 2, py: 3, typography: 'body1', lineHeight: 1.6 }}>
      <Button
        startIcon={<ArrowBack />}
        onClick={() => (canGoBack ? navigate(-1) : navigate('/dashboard'))}
        sx={{ mb: 2, ml: -1 }}
      >
        {canGoBack ? 'Back' : SITE_NAME}
      </Button>
      <Typography variant="h4" component="h1" fontWeight={600}>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        Last updated {LEGAL_LAST_UPDATED}
      </Typography>
      {children}
    </Box>
  );
}
