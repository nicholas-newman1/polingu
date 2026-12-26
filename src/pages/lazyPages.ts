import { lazy } from 'react';

// Loaded on first visit: the reader brings pdf.js, and the admin pages are for admins only.
export const ReaderPage = lazy(() =>
  import('./ReaderPage').then((m) => ({ default: m.ReaderPage }))
);
export const SentenceGeneratorPage = lazy(() =>
  import('./SentenceGenerator').then((m) => ({ default: m.SentenceGeneratorPage }))
);
export const AdminContentPage = lazy(() =>
  import('./AdminContentPage').then((m) => ({ default: m.AdminContentPage }))
);
export const MissingSentencesPage = lazy(() =>
  import('./MissingSentencesPage').then((m) => ({ default: m.MissingSentencesPage }))
);
