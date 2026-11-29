import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Card,
  CardContent,
  FormControlLabel,
  Switch,
  Typography,
  Button,
  LinearProgress,
  Chip,
  Link,
  TextField,
} from '@mui/material';
import VolumeUp from '@mui/icons-material/VolumeUp';
import CloudDownload from '@mui/icons-material/CloudDownload';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import CloudOff from '@mui/icons-material/CloudOff';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import DashboardCustomize from '@mui/icons-material/DashboardCustomize';
import FileDownload from '@mui/icons-material/FileDownload';
import DeleteForever from '@mui/icons-material/DeleteForever';
import { Link as RouterLink } from 'react-router-dom';
import { styled } from '../lib/styled';
import { useAppSettings } from '../contexts/AppSettingsContext';
import { useAuthContext } from '../contexts/AuthContext';
import { useSnackbar } from '../contexts/SnackbarContext';
import { accountErrorMessage, deleteAccountFor, downloadAccountDataFor } from '../lib/account';
import { CONTACT_EMAIL } from './legal/LegalLayout';
import { DeleteAccountDialog } from '../components/DeleteAccountDialog';
import { useConjugation, useDeclension, useSentences, useVocabulary } from '../hooks/useReviewData';
import {
  preloadAudioFiles,
  getAudioCacheCount,
  clearAudioCache,
  formatCacheSize,
  getAudioCacheSize,
  type PreloadProgress,
} from '../lib/audioPreloader';
import type { Verb } from '../types/conjugation';
import { CustomizeDashboardDialog } from '../components/CustomizeDashboardDialog';

const PageContainer = styled(Box)(({ theme }) => ({
  maxWidth: 600,
  margin: '0 auto',
  padding: theme.spacing(2),
}));

const SettingCard = styled(Card)(({ theme }) => ({
  marginBottom: theme.spacing(2),
}));

const SettingRow = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: theme.spacing(1, 0),
}));

const SettingInfo = styled(Box)({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
});

const SettingIcon = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 40,
  height: 40,
  borderRadius: 8,
  backgroundColor: theme.palette.action.hover,
  color: theme.palette.text.secondary,
}));

const ProgressContainer = styled(Box)(({ theme }) => ({
  marginTop: theme.spacing(2),
  padding: theme.spacing(2),
  backgroundColor: theme.palette.action.hover,
  borderRadius: 8,
}));

const StatsRow = styled(Box)(({ theme }) => ({
  display: 'flex',
  gap: theme.spacing(2),
  marginTop: theme.spacing(2),
  flexWrap: 'wrap',
}));

// Helper to extract all audio URLs from verbs (infinitive + all conjugation forms)
function getVerbAudioUrls(verbs: Verb[]): Array<{ audioUrl?: string }> {
  const items: Array<{ audioUrl?: string }> = [];

  for (const verb of verbs) {
    // Infinitive audio
    if (verb.infinitiveAudioUrl) {
      items.push({ audioUrl: verb.infinitiveAudioUrl });
    }

    // All conjugation form audio
    const tenses = ['present', 'past', 'future', 'imperative', 'conditional'] as const;
    for (const tense of tenses) {
      const forms = verb.conjugations[tense];
      if (forms) {
        for (const form of Object.values(forms)) {
          if (form?.audioUrl) {
            items.push({ audioUrl: form.audioUrl });
          }
        }
      }
    }
  }

  return items;
}

const loadCacheStats = () => Promise.all([getAudioCacheCount(), getAudioCacheSize()]);

/** Learners ask by email to download or delete their data; an admin runs the request. */
function AccountSection() {
  const { user, isAdmin } = useAuthContext();
  if (!user) return null;

  return (
    <SettingCard>
      <CardContent>
        <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1 }}>
          Account
        </Typography>
        {user.email && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Signed in as {user.email}
          </Typography>
        )}
        <Typography variant="body2" color="text.secondary">
          To get a copy of your data or delete your account, email{' '}
          <Link href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</Link> from this account&apos;s
          email address.
        </Typography>
        {isAdmin && <AccountRequests />}
      </CardContent>
    </SettingCard>
  );
}

/** Admin tools for a learner's data request, by their email address or uid. */
function AccountRequests() {
  const { showSnackbar } = useSnackbar();
  const [account, setAccount] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const target = account.trim();

  const handleExport = async () => {
    setIsExporting(true);
    try {
      await downloadAccountDataFor(target);
    } catch (error) {
      console.error('Data export failed:', error);
      showSnackbar(accountErrorMessage(error, "The data couldn't be downloaded."), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDelete = async (): Promise<string | null> => {
    try {
      await deleteAccountFor(target);
    } catch (error) {
      console.error('Account deletion failed:', error);
      return accountErrorMessage(error, "The account couldn't be deleted. Please try again.");
    }
    showSnackbar(`Deleted ${target}.`, 'success');
    setAccount('');
    return null;
  };

  return (
    <Box sx={{ mt: 3 }}>
      <Typography variant="body1" sx={{ mb: 1 }}>
        Data requests (admin)
      </Typography>
      <TextField
        label="Learner's email or user ID"
        value={account}
        onChange={(event) => setAccount(event.target.value)}
        size="small"
        fullWidth
        autoComplete="off"
        slotProps={{ htmlInput: { 'data-qa': 'account-request-input' } }}
      />
      <Box sx={{ display: 'flex', gap: 2, mt: 2 }}>
        <Button
          variant="outlined"
          startIcon={<FileDownload />}
          onClick={handleExport}
          disabled={!target || isExporting}
          data-qa="download-account-data"
        >
          {isExporting ? 'Preparing…' : 'Download data'}
        </Button>
        <Button
          variant="outlined"
          color="error"
          startIcon={<DeleteForever />}
          onClick={() => setDeleteOpen(true)}
          disabled={!target}
          data-qa="open-delete-account"
        >
          Delete account
        </Button>
      </Box>
      <DeleteAccountDialog
        account={target}
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDelete={handleDelete}
      />
    </Box>
  );
}

export function SettingsPage() {
  const { settings, updateSettings } = useAppSettings();
  const { systemSentences } = useSentences();
  const { systemWords } = useVocabulary();
  const { systemCards: systemDeclensionCards } = useDeclension();
  const { verbs } = useConjugation();

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<PreloadProgress | null>(null);
  const [cacheCount, setCacheCount] = useState(0);
  const [cacheSize, setCacheSize] = useState(0);
  const [isClearing, setIsClearing] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // Calculate total audio items
  const allAudioItems = useMemo(() => {
    const items: Array<{ audioUrl?: string }> = [
      ...systemSentences,
      ...systemWords,
      ...systemDeclensionCards,
      ...getVerbAudioUrls(verbs),
    ];
    return items.filter((item) => item.audioUrl);
  }, [systemSentences, systemWords, systemDeclensionCards, verbs]);

  const refreshCacheStats = useCallback(async () => {
    const [count, size] = await loadCacheStats();
    setCacheCount(count);
    setCacheSize(size);
  }, []);

  // Load cache stats on mount
  useEffect(() => {
    let cancelled = false;
    loadCacheStats().then(([count, size]) => {
      if (cancelled) return;
      setCacheCount(count);
      setCacheSize(size);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAutoPlayChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    updateSettings({ autoPlayAudio: event.target.checked });
  };

  const handleHidePolishChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    updateSettings({ hidePolishText: event.target.checked });
  };

  const handleDownloadAudio = async () => {
    if (isDownloading || !navigator.onLine) return;

    setIsDownloading(true);
    setDownloadProgress({ loaded: 0, total: allAudioItems.length, failed: 0 });

    try {
      await preloadAudioFiles(allAudioItems, (progress) => {
        setDownloadProgress(progress);
      });
      await refreshCacheStats();
    } finally {
      setIsDownloading(false);
      setDownloadProgress(null);
    }
  };

  const handleClearCache = async () => {
    setIsClearing(true);
    try {
      await clearAudioCache();
      await refreshCacheStats();
    } finally {
      setIsClearing(false);
    }
  };

  const progressPercent = downloadProgress
    ? Math.round((downloadProgress.loaded / downloadProgress.total) * 100)
    : 0;

  return (
    <PageContainer>
      <Typography variant="h5" fontWeight={600} sx={{ mb: 3 }}>
        Settings
      </Typography>

      <SettingCard>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 2 }}>
            Audio
          </Typography>

          <SettingRow>
            <SettingInfo>
              <SettingIcon>
                <VolumeUp />
              </SettingIcon>
              <Box>
                <Typography variant="body1">Auto-play audio &amp; chimes</Typography>
                <Typography variant="body2" color="text.secondary">
                  Automatically play card audio and soft completion chimes
                </Typography>
              </Box>
            </SettingInfo>
            <FormControlLabel
              control={<Switch checked={settings.autoPlayAudio} onChange={handleAutoPlayChange} />}
              label=""
            />
          </SettingRow>

          <SettingRow>
            <SettingInfo>
              <SettingIcon>
                <VisibilityOff />
              </SettingIcon>
              <Box>
                <Typography variant="body1">Hide Polish text</Typography>
                <Typography variant="body2" color="text.secondary">
                  Hide Polish text on flashcards to focus on learning by audio
                </Typography>
              </Box>
            </SettingInfo>
            <FormControlLabel
              control={
                <Switch checked={settings.hidePolishText} onChange={handleHidePolishChange} />
              }
              label=""
            />
          </SettingRow>
        </CardContent>
      </SettingCard>

      <SettingCard>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 2 }}>
            Dashboard
          </Typography>

          <SettingRow>
            <SettingInfo>
              <SettingIcon>
                <DashboardCustomize />
              </SettingIcon>
              <Box>
                <Typography variant="body1">Customize dashboard order</Typography>
                <Typography variant="body2" color="text.secondary">
                  Rearrange the cards on your dashboard and side menu
                </Typography>
              </Box>
            </SettingInfo>
            <Button
              variant="outlined"
              onClick={() => setCustomizeOpen(true)}
              data-qa="open-customize-dashboard"
            >
              Customize
            </Button>
          </SettingRow>
        </CardContent>
      </SettingCard>

      <SettingCard>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 2 }}>
            Offline Audio
          </Typography>

          <SettingRow>
            <SettingInfo>
              <SettingIcon>
                <CloudDownload />
              </SettingIcon>
              <Box>
                <Typography variant="body1">Download audio for offline use</Typography>
                <Typography variant="body2" color="text.secondary">
                  Pre-download all audio files so they work without internet
                </Typography>
              </Box>
            </SettingInfo>
          </SettingRow>

          <StatsRow>
            <Chip label={`${cacheCount} files cached`} size="small" variant="outlined" />
            {cacheSize > 0 && (
              <Chip label={formatCacheSize(cacheSize)} size="small" variant="outlined" />
            )}
            <Chip
              label={`${allAudioItems.length} total audio files`}
              size="small"
              color="primary"
              variant="outlined"
            />
          </StatsRow>

          {isDownloading && downloadProgress && (
            <ProgressContainer>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="body2">
                  Downloading: {downloadProgress.loaded} / {downloadProgress.total}
                </Typography>
                <Typography variant="body2" fontWeight={600}>
                  {progressPercent}%
                </Typography>
              </Box>
              <LinearProgress variant="determinate" value={progressPercent} />
              {downloadProgress.failed > 0 && (
                <Typography variant="caption" color="error" sx={{ mt: 1, display: 'block' }}>
                  {downloadProgress.failed} files failed to download
                </Typography>
              )}
            </ProgressContainer>
          )}

          <Box sx={{ display: 'flex', gap: 2, mt: 3 }}>
            <Button
              variant="contained"
              startIcon={isDownloading ? null : <CloudDownload />}
              onClick={handleDownloadAudio}
              disabled={isDownloading || !navigator.onLine}
            >
              {isDownloading ? 'Downloading...' : 'Download All Audio'}
            </Button>
            <Button
              variant="outlined"
              color="error"
              startIcon={<DeleteOutline />}
              onClick={handleClearCache}
              disabled={isClearing || cacheCount === 0}
            >
              {isClearing ? 'Clearing...' : 'Clear Cache'}
            </Button>
          </Box>

          {!navigator.onLine && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2 }}>
              <CloudOff color="warning" fontSize="small" />
              <Typography variant="body2" color="warning.main">
                You're offline. Connect to download audio.
              </Typography>
            </Box>
          )}
        </CardContent>
      </SettingCard>

      <AccountSection />

      <Typography variant="body2" color="text.secondary" align="center" sx={{ mt: 3 }}>
        <Link component={RouterLink} to="/privacy" color="inherit">
          Privacy policy
        </Link>
        {' · '}
        <Link component={RouterLink} to="/terms" color="inherit">
          Terms of use
        </Link>
      </Typography>

      <CustomizeDashboardDialog open={customizeOpen} onClose={() => setCustomizeOpen(false)} />
    </PageContainer>
  );
}
