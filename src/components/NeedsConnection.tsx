import { cloneElement, type ReactElement } from 'react';
import { Box, Tooltip, type SxProps, type Theme } from '@mui/material';
import { useIsOnline } from '../hooks/useIsOnline';

interface NeedsConnectionProps {
  /** A single button, or anything else that takes `disabled`. */
  children: ReactElement<{ disabled?: boolean }>;
  /** For the element around the button, when it has to fill or align within its parent. */
  sx?: SxProps<Theme>;
}

/** Greys out a button while there is no connection, and says why when it's pointed at or tapped. */
export function NeedsConnection({ children, sx }: NeedsConnectionProps) {
  const isOnline = useIsOnline();
  return (
    <Tooltip title={isOnline ? '' : 'Needs a connection'} arrow enterTouchDelay={0}>
      <Box component="span" sx={[{ display: 'inline-flex' }, ...(Array.isArray(sx) ? sx : [sx])]}>
        {isOnline ? children : cloneElement(children, { disabled: true })}
      </Box>
    </Tooltip>
  );
}
