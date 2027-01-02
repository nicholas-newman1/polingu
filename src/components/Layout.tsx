import { Suspense, useContext } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Box } from '@mui/material';
import { styled } from '../lib/styled';
import { BoxIconButton } from './BoxIconButton';
import Home from '@mui/icons-material/Home';
import { Header } from './Header';
import { OfflineDataKeeper } from './OfflineDataKeeper';
import { QuickAddFab } from './QuickAddFab';
import { PageLoading } from './PageLoading';
import { ScrollToTopOnNavigate } from './ScrollToTopOnNavigate';
import { CheatSheetDrawers } from './BottomMenu/CheatSheetDrawer';
import { TranslatorModal } from './BottomMenu/TranslatorModal';
import { LimitReachedDialog } from './LimitReachedDialog';
import { BottomMenuBar } from './BottomMenu/BottomMenuBar';
import { useAuthContext } from '../contexts/AuthContext';
import { useConfirmSignOut } from '../hooks/useConfirmSignOut';
import { PageTitleContext, PageTitleProvider } from '../contexts/PageTitleContext';
import { AddToVocabularyProvider } from '../contexts/AddToVocabularyContext';
import { ExplainTranslationProvider } from '../contexts/ExplainTranslationContext';
import { AddSentenceProvider } from '../contexts/AddSentenceContext';
import { ConversationProvider } from '../contexts/ConversationContext';
import { ListeningMiniBar } from './ListeningMiniBar';
import { HEADER_HEIGHT } from '../constants/layout';

const PageContainer = styled(Box)({
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
});

const MainArea = styled(Box)({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
});

const HeaderRow = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1.5),
  padding: theme.spacing(0, 2),
  borderBottom: `1px solid ${theme.palette.divider}`,
  height: HEADER_HEIGHT,
  position: 'sticky',
  top: 0,
  zIndex: theme.zIndex.appBar + 1,
  backgroundColor: theme.palette.background.default,
  [theme.breakpoints.up('md')]: {
    padding: theme.spacing(0, 3),
  },
}));

const ContentArea = styled(Box)(({ theme }) => ({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  overflowX: 'clip',
  padding: theme.spacing(2),
  paddingBottom: theme.spacing(16),
  [theme.breakpoints.up('md')]: {
    padding: theme.spacing(3),
    paddingBottom: theme.spacing(16),
  },
}));

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/declension': 'Declension',
  '/vocabulary': 'Vocabulary',
  '/vocabulary/recognition': 'Recognition',
  '/vocabulary/production': 'Production',
  '/sentences': 'Sentences',
  '/sentences/recognition': 'Recognition',
  '/sentences/production': 'Production',
  '/conjugation': 'Conjugation',
  '/conjugation/recognition': 'Recognition',
  '/conjugation/production': 'Production',
  '/aspect-pairs': 'Aspect Pairs',
  '/consonant-driller': 'Consonant Driller',
  '/conversation': 'Conversation',
  '/my-vocabulary': 'My Vocabulary',
  '/my-declensions': 'My Declensions',
  '/my-sentences': 'My Sentences',
  '/library': 'Library',
  '/reader': 'Reader',
  '/audio': 'Audio',
  '/listen': 'Listening',
  '/listen/play': 'Listening',
  '/settings': 'Settings',
  '/admin/generator': 'Sentence Generator',
  '/admin/missing-sentences': 'Missing Sentences',
};

/**
 * Back arrows for nested pages only; top-level pages use the Home button instead.
 */
const BACK_ROUTES: Record<string, string> = {
  '/vocabulary/recognition': '/vocabulary',
  '/vocabulary/production': '/vocabulary',
  '/sentences/recognition': '/sentences',
  '/sentences/production': '/sentences',
  '/conjugation/recognition': '/conjugation',
  '/conjugation/production': '/conjugation',
  '/listen/play': '/listen',
};

const BACK_ROUTE_PATTERNS: Array<{ pattern: RegExp; backPath: string }> = [
  { pattern: /^\/reader\//, backPath: '/library' },
  { pattern: /^\/audio\//, backPath: '/audio' },
];

function LayoutContent() {
  const { user, signOut } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();
  const pageTitleContext = useContext(PageTitleContext);
  const onDashboard = location.pathname === '/dashboard';
  const { confirmSignOut, confirmDialog } = useConfirmSignOut();

  const handleSignOut = async () => {
    if (!(await confirmSignOut())) return;
    await signOut();
    navigate('/login');
  };

  const defaultTitle = PAGE_TITLES[location.pathname];
  const pageTitle = pageTitleContext?.customTitle || defaultTitle;
  return (
    <AddToVocabularyProvider>
      <ExplainTranslationProvider>
        <AddSentenceProvider>
          <PageContainer>
            <MainArea>
              <HeaderRow>
                {!onDashboard && (
                  <BoxIconButton
                    variant="outlined"
                    onClick={() => navigate('/dashboard')}
                    size="small"
                    aria-label="Home"
                  >
                    <Home />
                  </BoxIconButton>
                )}
                <Box sx={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                  <Header
                    user={user}
                    onSignOut={handleSignOut}
                    pageTitle={pageTitle}
                    backPath={
                      BACK_ROUTES[location.pathname] ||
                      BACK_ROUTE_PATTERNS.find((p) => p.pattern.test(location.pathname))?.backPath
                    }
                  />
                </Box>
              </HeaderRow>

              <ContentArea>
                <ScrollToTopOnNavigate />
                <Suspense fallback={<PageLoading />}>
                  <Outlet />
                </Suspense>
              </ContentArea>
            </MainArea>

            <CheatSheetDrawers />
            <TranslatorModal />
            <LimitReachedDialog />
            {confirmDialog}
            <OfflineDataKeeper />

            {user && <QuickAddFab />}
            <ListeningMiniBar />
            <BottomMenuBar showTranslator={!!user} />
          </PageContainer>
        </AddSentenceProvider>
      </ExplainTranslationProvider>
    </AddToVocabularyProvider>
  );
}

export function Layout() {
  return (
    <PageTitleProvider>
      <ConversationProvider>
        <LayoutContent />
      </ConversationProvider>
    </PageTitleProvider>
  );
}
