import { useState } from 'react';
import { Box, Popover, Typography } from '@mui/material';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import CloudSyncIcon from '@mui/icons-material/CloudSync';
import { BoxIconButton } from './BoxIconButton';
import { useAuthContext } from '../contexts/AuthContext';
import { useIsOnline } from '../hooks/useIsOnline';
import { usePendingChangeCount } from '../hooks/usePendingChangeCount';
import { countOf } from '../lib/utils/countOf';

const SCREEN_READER_ONLY = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

/**
 * A small cloud in the header while there is no connection, and afterwards until what was done
 * meanwhile has reached the learner's account. Tapping it says what that means.
 */
export function OfflineIndicator() {
  const { user } = useAuthContext();
  const isOnline = useIsOnline();
  const pendingCount = usePendingChangeCount();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  // Online, every save is pending for a moment, which is nothing to show.
  const [isCatchingUp, setIsCatchingUp] = useState(false);
  if (!isOnline && !isCatchingUp) setIsCatchingUp(true);
  if (isOnline && isCatchingUp && pendingCount === 0) setIsCatchingUp(false);

  const changes = countOf(pendingCount, 'change');
  const title = isOnline ? 'Saving to your account' : "You're offline";
  return (
    <>
      <Box component="span" role="status" sx={SCREEN_READER_ONLY}>
        {isOnline ? '' : title}
      </Box>
      {(!isOnline || isCatchingUp) && (
        <>
          <BoxIconButton
            size="small"
            onClick={(event) => setAnchorEl(event.currentTarget)}
            aria-label={title}
            aria-haspopup="dialog"
          >
            {isOnline ? <CloudSyncIcon /> : <CloudOffIcon />}
          </BoxIconButton>
          <Popover
            open={!!anchorEl}
            anchorEl={anchorEl}
            onClose={() => setAnchorEl(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{
              paper: { role: 'dialog', 'aria-label': title, sx: { maxWidth: 300, mt: 1, p: 2 } },
            }}
          >
            <Typography variant="subtitle2" fontWeight={600}>
              {title}
            </Typography>
            {isOnline ? (
              <Typography variant="body2" color="text.secondary">
                {changes} still to send. Keep studying while this finishes.
              </Typography>
            ) : (
              <>
                <Typography variant="body2" color="text.secondary">
                  You can keep studying. Anything greyed out needs a connection.
                </Typography>
                {user && pendingCount > 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {changes} kept on this device, to be saved to your account once you&apos;re back
                    online.
                  </Typography>
                )}
              </>
            )}
          </Popover>
        </>
      )}
    </>
  );
}
