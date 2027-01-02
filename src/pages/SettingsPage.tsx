import { useState, useEffect } from 'react';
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
import { useAudioDownload } from '../hooks/useAudioDownload';
import { useCardAudioUrls } from '../hooks/useCardAudioUrls';
import { useIsOnline } from '../hooks/useIsOnline';
import {
  downloadAudio,
  getSavedAudio,
  rememberAudioChoice,
  removeSavedAudio,
  type AudioDownload,
  type SavedAudio,
} from '../lib/offlineAudio';
import { countOf } from '../lib/utils/countOf';
import { formatBytes } from '../lib/utils/formatBytes';
import { NeedsConnection } from '../components/NeedsConnection';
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

/** The audio kept on this device, so that cards can be heard without a connection. */
function OfflineAudioSection() {
  const isOnline = useIsOnline();
  const urls = useCardAudioUrls();
  const download = useAudioDownload();
  const { isRunning, failed, isFull } = download;
  // What was found on the device, and when: for which clips and after which download. Looking
  // takes some seconds.
  const [saved, setSaved] = useState<SavedAudio & { total: number; after: AudioDownload | null }>({
    count: 0,
    bytes: 0,
    total: 0,
    after: null,
  });
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    if (download.isRunning) return;
    let cancelled = false;
    void getSavedAudio(urls).then((found) => {
      if (!cancelled) setSaved({ ...found, total: urls.length, after: download });
    });
    return () => {
      cancelled = true;
    };
  }, [urls, download]);

  const { count, total } = isRunning
    ? { count: download.saved, total: download.total }
    : { count: saved.count, total: urls.length };
  const isCounted = isRunning || (total > 0 && saved.total === total && saved.after === download);
  const percent = total ? Math.floor((count / total) * 100) : 0;

  const handleDownload = () => {
    rememberAudioChoice('on');
    void downloadAudio(urls);
  };

  const handleClear = async () => {
    setIsClearing(true);
    try {
      rememberAudioChoice('off');
      await removeSavedAudio();
    } finally {
      setIsClearing(false);
    }
  };

  return (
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
              <Typography variant="body1">Keep all card audio on this device</Typography>
              <Typography variant="body2" color="text.secondary">
                So it plays without a connection. New audio is added by itself, unless your browser
                says you&apos;re on mobile data.
              </Typography>
            </Box>
          </SettingInfo>
        </SettingRow>

        <StatsRow>
          <Chip
            label={
              isCounted
                ? `${count.toLocaleString()} of ${total.toLocaleString()} files on this device`
                : 'Checking what is on this device...'
            }
            size="small"
            color={isCounted && count === total ? 'success' : 'default'}
            variant="outlined"
          />
          {isCounted && !isRunning && saved.bytes > 0 && (
            <Chip label={formatBytes(saved.bytes)} size="small" variant="outlined" />
          )}
        </StatsRow>

        {isRunning && (
          <ProgressContainer>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
              <Typography variant="body2">You can leave this page while it downloads.</Typography>
              <Typography variant="body2" fontWeight={600}>
                {percent}%
              </Typography>
            </Box>
            <LinearProgress
              variant="determinate"
              value={percent}
              aria-label="Audio downloaded so far"
            />
          </ProgressContainer>
        )}
        {failed > 0 && (
          <Typography variant="body2" color="error" sx={{ mt: 2 }}>
            {countOf(failed, 'file')} couldn&apos;t be downloaded.
            {!isRunning && ' Download again to retry.'}
          </Typography>
        )}
        {isFull && (
          <Typography variant="body2" color="error" sx={{ mt: 2 }}>
            There&apos;s no room on this device for the rest of the audio.
          </Typography>
        )}

        <Box sx={{ display: 'flex', gap: 2, mt: 3 }}>
          <Button
            variant="contained"
            startIcon={isRunning ? null : <CloudDownload />}
            onClick={handleDownload}
            disabled={!isCounted || isRunning || isClearing || !isOnline || count === total}
          >
            {isRunning ? 'Downloading...' : 'Download All Audio'}
          </Button>
          <Button
            variant="outlined"
            color="error"
            startIcon={<DeleteOutline />}
            onClick={handleClear}
            disabled={isClearing || count === 0}
          >
            {isClearing ? 'Clearing...' : 'Clear Cache'}
          </Button>
        </Box>

        {!isOnline && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2 }}>
            <CloudOff color="warning" fontSize="small" />
            <Typography variant="body2" color="warning.main">
              You&apos;re offline. Connect to download audio.
            </Typography>
          </Box>
        )}
      </CardContent>
    </SettingCard>
  );
}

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
        <NeedsConnection>
          <Button
            variant="outlined"
            startIcon={<FileDownload />}
            onClick={handleExport}
            disabled={!target || isExporting}
            data-qa="download-account-data"
          >
            {isExporting ? 'Preparing…' : 'Download data'}
          </Button>
        </NeedsConnection>
        <NeedsConnection>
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
        </NeedsConnection>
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
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const handleAutoPlayChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    updateSettings({ autoPlayAudio: event.target.checked });
  };

  const handleHidePolishChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    updateSettings({ hidePolishText: event.target.checked });
  };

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

      <OfflineAudioSection />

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
